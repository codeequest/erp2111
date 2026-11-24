/**
 * StockService — the ONLY way stock may change. Exported by InventoryModule
 * (import InventoryModule, then inject StockService).
 *
 *   post(moves: StockMoveInput[], user: Pick<RequestUser, 'id'>, tx?: Prisma.TransactionClient)
 *     : Promise<PostedStockMove[]>
 *
 *   Writes the StockMove rows and updates StockBalance in ONE transaction: the caller's `tx`
 *   when given (recommended: post inside the transaction that validates your document), else
 *   its own. Nothing is written if any move is refused.
 *
 *   - Locks the product rows (SELECT ... FOR UPDATE, sorted by id: no deadlock) then the
 *     balance rows (upserted, then FOR UPDATE), so concurrent posts on a product are serialised.
 *   - quantity is SIGNED and in the base unit: OPENING / RECEIPT / TRANSFER_IN / CUSTOMER_RETURN
 *     > 0, DELIVERY / TRANSFER_OUT < 0, ADJUSTMENT any non-zero. 4 decimals (rounded).
 *   - Weighted average cost (Product.averageCost, stock of ALL warehouses):
 *       valued entries = RECEIPT, OPENING, CUSTOMER_RETURN (at their unitCost; current cost when
 *       omitted) and a positive ADJUSTMENT given a unitCost;
 *       new cost = (total stock x cost + qty x unit cost) / (total stock + qty);
 *       total stock <= 0 before the entry -> new cost = the entry's unit cost.
 *     Other moves (outs, transfers, positive adjustments without unitCost) are written at the
 *     current average cost (StockMove.unitCost) and leave it unchanged. TRANSFER_IN keeps a
 *     given unitCost (the cost of its OUT side).
 *   - Refuses (422 UnprocessableEntity) an out that would take a warehouse balance below zero,
 *     unless CompanySettings.allowNegativeStock. 400 for a wrong sign / zero quantity,
 *     404 unknown product or warehouse, 400 inactive warehouse.
 *   - Does not write AuditLog: the caller logs its document (adjustment, receipt, delivery...).
 *
 * Example (inside a goods receipt validation):
 *   await this.prisma.$transaction(async (tx) => {
 *     const number = await this.sequences.next('GOODS_RECEIPT', tx);
 *     ...
 *     await this.stock.post(lines.map((l) => ({
 *       productId: l.productId, warehouseId, type: 'RECEIPT', quantity: l.baseQty,
 *       unitCost: l.baseUnitCost, sourceType: 'GoodsReceipt', sourceId: receipt.id, reference: number,
 *     })), user, tx);
 *   });
 */
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma, StockMoveType } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Num, D } from '../../common/document-totals';
import { RequestUser } from '../../common/types/request-user';
import { PrismaService } from '../../prisma/prisma.service';
import { balanceKey, planStockPost, StockPlanError } from './stock-costing';

type Dec = Prisma.Decimal;

export interface StockMoveInput {
  productId: string;
  warehouseId: string;
  type: StockMoveType;
  /** Signed quantity in the base unit (see the sign rules above) */
  quantity: Num;
  /** Cost per base unit for valued entries; ignored on outs (current average cost is used) */
  unitCost?: Num | null;
  /** Source document, e.g. ('GoodsReceipt', id) */
  sourceType?: string | null;
  sourceId?: string | null;
  /** Human-readable document number, e.g. "GR-2026-00012" */
  reference?: string | null;
  /** Required by the adjustment screens (not enforced here) */
  reason?: string | null;
  /** Groups the OUT and IN rows of one transfer */
  transferId?: string | null;
}

export interface PostedStockMove {
  id: string;
  productId: string;
  warehouseId: string;
  type: StockMoveType;
  quantity: Dec;
  unitCost: Dec;
  /** Balance of the product in that warehouse after this move */
  balanceAfter: Dec;
  /** Product average cost after this move */
  averageCostAfter: Dec;
  createdAt: Date;
}

interface LockedProduct {
  id: string;
  sku: string;
  average_cost: Prisma.Decimal;
}

@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  async post(
    moves: StockMoveInput[],
    user: Pick<RequestUser, 'id'>,
    tx?: Prisma.TransactionClient,
  ): Promise<PostedStockMove[]> {
    if (!moves.length) return [];
    if (tx) return this.postIn(moves, user, tx);
    return this.prisma.$transaction((t) => this.postIn(moves, user, t));
  }

  /** Current balances (no lock) of some products in one warehouse: productId -> quantity. */
  async balances(
    productIds: string[],
    warehouseId: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<Map<string, Dec>> {
    const rows = await db.stockBalance.findMany({
      where: { warehouseId, productId: { in: productIds } },
      select: { productId: true, quantity: true },
    });
    return new Map(rows.map((r) => [r.productId, r.quantity]));
  }

  private async postIn(
    moves: StockMoveInput[],
    user: Pick<RequestUser, 'id'>,
    tx: Prisma.TransactionClient,
  ): Promise<PostedStockMove[]> {
    const productIds = [...new Set(moves.map((m) => m.productId))].sort();
    const warehouseIds = [...new Set(moves.map((m) => m.warehouseId))];

    const products = await tx.$queryRaw<LockedProduct[]>`
      SELECT id::text AS id, sku, average_cost FROM products
      WHERE id = ANY(${productIds}::uuid[]) ORDER BY id FOR UPDATE`;
    if (products.length !== productIds.length) {
      const found = new Set(products.map((p) => p.id));
      throw new NotFoundException(
        `Unknown product: ${productIds.filter((id) => !found.has(id)).join(', ')}`,
      );
    }

    const warehouses = await tx.warehouse.findMany({
      where: { id: { in: warehouseIds } },
      select: { id: true, code: true, isActive: true },
    });
    if (warehouses.length !== warehouseIds.length) {
      const found = new Set(warehouses.map((w) => w.id));
      throw new NotFoundException(
        `Unknown warehouse: ${warehouseIds.filter((id) => !found.has(id)).join(', ')}`,
      );
    }
    const inactive = warehouses.filter((w) => !w.isActive);
    if (inactive.length) {
      throw new BadRequestException(
        `Warehouse ${inactive.map((w) => w.code).join(', ')} is inactive`,
      );
    }

    // Create the missing balance rows, then lock every touched pair.
    const pairs = [...new Map(moves.map((m) => [balanceKey(m.productId, m.warehouseId), m])).values()]
      .map((m) => ({ productId: m.productId, warehouseId: m.warehouseId }))
      .sort((a, b) =>
        a.productId === b.productId
          ? a.warehouseId.localeCompare(b.warehouseId)
          : a.productId.localeCompare(b.productId),
      );
    await tx.stockBalance.createMany({
      data: pairs.map((p) => ({ ...p, quantity: 0 })),
      skipDuplicates: true,
    });
    const pairValues = Prisma.join(
      pairs.map((p) => Prisma.sql`(${p.productId}::uuid, ${p.warehouseId}::uuid)`),
    );
    const locked = await tx.$queryRaw<
      { product_id: string; warehouse_id: string; quantity: Prisma.Decimal }[]
    >`
      SELECT product_id::text AS product_id, warehouse_id::text AS warehouse_id, quantity
      FROM stock_balances WHERE (product_id, warehouse_id) IN (${pairValues})
      ORDER BY product_id, warehouse_id FOR UPDATE`;

    const totalsRows = await tx.stockBalance.groupBy({
      by: ['productId'],
      where: { productId: { in: productIds } },
      _sum: { quantity: true },
    });
    const settings = await tx.companySettings.findUnique({
      where: { id: 1 },
      select: { allowNegativeStock: true },
    });

    let plan;
    try {
      plan = planStockPost(
        moves,
        {
          balances: new Map(
            locked.map((b) => [balanceKey(b.product_id, b.warehouse_id), D(b.quantity)]),
          ),
          costs: new Map(products.map((p) => [p.id, D(p.average_cost)])),
          totals: new Map(totalsRows.map((t) => [t.productId, D(t._sum.quantity ?? 0)])),
          labels: new Map(products.map((p) => [p.id, p.sku])),
          warehouseLabels: new Map(warehouses.map((w) => [w.id, w.code])),
        },
        settings?.allowNegativeStock ?? false,
      );
    } catch (e) {
      if (e instanceof StockPlanError) {
        if (e.kind === 'insufficient') throw new UnprocessableEntityException(e.message);
        throw new BadRequestException(e.message);
      }
      throw e;
    }

    // One millisecond apart, after the latest move of these products (they are locked), so the
    // ledger order (created_at) is always the posting order.
    const last = await tx.stockMove.aggregate({
      where: { productId: { in: productIds } },
      _max: { createdAt: true },
    });
    const start = Math.max(Date.now(), (last._max.createdAt?.getTime() ?? 0) + 1);
    const at = (i: number) => new Date(start + i);
    const ids = plan.moves.map(() => randomUUID());
    await tx.stockMove.createMany({
      data: plan.moves.map((p, i) => {
        const m = moves[p.index];
        return {
          id: ids[i],
          createdAt: at(i),
          productId: p.productId,
          warehouseId: p.warehouseId,
          type: p.type,
          quantity: p.quantity,
          unitCost: p.unitCost,
          sourceType: m.sourceType ?? null,
          sourceId: m.sourceId ?? null,
          reference: m.reference ?? null,
          reason: m.reason ?? null,
          transferId: m.transferId ?? null,
          createdById: user.id,
        };
      }),
    });

    for (const [key, quantity] of plan.balances) {
      const [productId, warehouseId] = key.split(':');
      await tx.stockBalance.update({
        where: { productId_warehouseId: { productId, warehouseId } },
        data: { quantity },
      });
    }
    for (const [id, averageCost] of plan.costs) {
      await tx.product.update({ where: { id }, data: { averageCost } });
    }

    return plan.moves.map((p, i) => ({
      id: ids[i],
      productId: p.productId,
      warehouseId: p.warehouseId,
      type: p.type,
      quantity: p.quantity,
      unitCost: p.unitCost,
      balanceAfter: p.balanceAfter,
      averageCostAfter: p.averageCostAfter,
      createdAt: at(i),
    }));
  }
}
