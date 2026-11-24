import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  PoSuggestionCreateResult,
  PoSuggestionLine,
  PoSuggestions,
  SupplierRef,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { CreateFromSuggestionsDto } from './dto/purchasing.dto';
import { buildSuggestionGroups, SuggestionCandidate } from './po-rules';
import { PurchaseOrdersService, stockByProduct } from './purchase-orders.service';
import { PO_LIST_INCLUDE, toPoListItem } from './purchase-orders.mapper';

type Db = Prisma.TransactionClient | PrismaService;

/** Orders whose remaining quantities count as "on order". */
const OPEN_PO_STATUSES = ['DRAFT', 'CONFIRMED', 'PARTIALLY_RECEIVED'] as const;

@Injectable()
export class PoSuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: PurchaseOrdersService,
  ) {}

  async suggestions(db: Db = this.prisma): Promise<PoSuggestions> {
    return { groups: buildSuggestionGroups(await this.candidates(db)), generatedAt: new Date().toISOString() };
  }

  /** Creates one draft PO per requested group, in one transaction. */
  async createFromSuggestions(
    dto: CreateFromSuggestionsDto,
    user: RequestUser,
  ): Promise<PoSuggestionCreateResult> {
    const ids = await this.prisma.$transaction(
      async (tx) => {
        const { groups } = await this.suggestions(tx);
        const all = groups.flatMap((g) => g.lines.map((line) => ({ line, supplierId: g.supplier?.id ?? null })));
        const created: string[] = [];
        const used = new Set<string>();
        for (const req of dto.groups) {
          let lines: PoSuggestionLine[];
          if (req.productIds) {
            const wanted = new Set(req.productIds);
            lines = all.filter((x) => wanted.has(x.line.product.id)).map((x) => x.line);
          } else {
            lines = all.filter((x) => x.supplierId === req.supplierId).map((x) => x.line);
          }
          // A product is ordered once even if two groups ask for it.
          lines = lines.filter((l) => !used.has(l.product.id));
          lines.forEach((l) => used.add(l.product.id));
          if (lines.length === 0) {
            throw new BadRequestException('Nothing to order for this supplier: the suggestions changed, reload them');
          }
          created.push(
            await this.orders.createDraftInTx(
              tx,
              {
                supplierId: req.supplierId,
                warehouseId: dto.warehouseId,
                lines: lines.map((l) => ({
                  productId: l.product.id,
                  unitId: l.unit.id,
                  quantity: l.suggestedQty,
                  unitPrice: l.unitPrice,
                })),
              },
              user,
            ),
          );
        }
        return created;
      },
      { timeout: 20_000 },
    );
    const rows = await this.prisma.purchaseOrder.findMany({
      where: { id: { in: ids } },
      orderBy: { number: 'asc' },
      include: PO_LIST_INCLUDE,
    });
    return { orders: rows.map(toPoListItem) };
  }

  private async candidates(db: Db): Promise<SuggestionCandidate[]> {
    const products = await db.product.findMany({
      where: { isActive: true, minStock: { gt: 0 } },
      include: {
        baseUnit: { select: { id: true, code: true, name: true } },
        taxRate: { select: { rate: true } },
        preferredSupplier: { select: { id: true, code: true, name: true, isActive: true } },
      },
    });
    if (products.length === 0) return [];
    const ids = products.map((p) => p.id);
    const [stock, onOrder, lastSuppliers] = await Promise.all([
      stockByProduct(db, ids),
      this.onOrder(db, ids),
      this.lastOrderSuppliers(db, ids),
    ]);
    const zero = new Prisma.Decimal(0);
    return products.map((p) => ({
      product: { id: p.id, sku: p.sku, name: p.name },
      unit: p.baseUnit,
      minStock: p.minStock,
      stock: stock.get(p.id) ?? zero,
      onOrder: onOrder.get(p.id) ?? zero,
      purchasePrice: p.purchasePrice,
      taxRate: p.taxRate?.rate ?? null,
      preferredSupplier:
        p.preferredSupplier && p.preferredSupplier.isActive ? ref(p.preferredSupplier) : null,
      lastOrderSupplier: lastSuppliers.get(p.id) ?? null,
    }));
  }

  /** Remaining quantity in base units on open POs, per product. */
  private async onOrder(db: Db, productIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const lines = await db.purchaseOrderLine.findMany({
      where: { productId: { in: productIds }, purchaseOrder: { status: { in: [...OPEN_PO_STATUSES] } } },
      select: { productId: true, quantity: true, receivedQty: true, unitFactor: true },
    });
    const map = new Map<string, Prisma.Decimal>();
    for (const l of lines) {
      const left = l.quantity.sub(l.receivedQty);
      if (!left.gt(0)) continue;
      map.set(l.productId, (map.get(l.productId) ?? new Prisma.Decimal(0)).add(left.mul(l.unitFactor)));
    }
    return map;
  }

  /** Active supplier of the latest non-cancelled PO containing each product. */
  private async lastOrderSuppliers(db: Db, productIds: string[]): Promise<Map<string, SupplierRef>> {
    const rows = await db.$queryRaw<{ product_id: string; id: string; code: string; name: string }[]>`
      SELECT DISTINCT ON (l.product_id) l.product_id::text AS product_id, s.id::text AS id, s.code, s.name
      FROM purchase_order_lines l
      JOIN purchase_orders po ON po.id = l.purchase_order_id
      JOIN suppliers s ON s.id = po.supplier_id
      WHERE l.product_id = ANY(${productIds}::uuid[])
        AND po.status <> 'CANCELLED'
        AND s.is_active = true
      ORDER BY l.product_id, po.order_date DESC, po.created_at DESC`;
    return new Map(rows.map((r) => [r.product_id, { id: r.id, code: r.code, name: r.name }]));
  }
}

function ref(s: { id: string; code: string; name: string }): SupplierRef {
  return { id: s.id, code: s.code, name: s.name };
}
