/**
 * Write side of the stock screens: adjustments after a count, transfers between warehouses,
 * opening balances import. Every operation goes through StockService.post inside one
 * transaction, takes its number from SequenceService (ADJ / TRF) and writes an AuditLog row.
 */
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type {
  StockAdjustmentResult,
  StockOpeningReport,
  StockOpeningRow,
  StockTransferResult,
} from '@erp/shared';
import { STOCK_OPENING_COLUMNS } from '@erp/shared';
import { D, round4 } from '../../common/document-totals';
import { readSheet, writeWorkbook } from '../../common/excel';
import { RequestUser } from '../../common/types/request-user';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StockAdjustmentDto, StockTransferDto } from './dto/stock.dto';
import { StockMoveInput, StockService } from './stock.service';

export const MAX_OPENING_ROWS = 5000;
const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;

const canCost = (user: RequestUser) => user.permissions.has('inventory.cost.view');

function assertUnique(ids: string[], what: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new BadRequestException(`${what} appears more than once: ${id}`);
    seen.add(id);
  }
}

@Injectable()
export class StockOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly sequences: SequenceService,
    private readonly audit: AuditService,
  ) {}

  private async products(ids: string[], db: Prisma.TransactionClient) {
    const rows = await db.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, sku: true, name: true },
    });
    if (rows.length !== ids.length) {
      const found = new Set(rows.map((r) => r.id));
      throw new NotFoundException(`Unknown product: ${ids.filter((i) => !found.has(i)).join(', ')}`);
    }
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ── Adjustments ───────────────────────────────────────────────────────────

  async adjust(dto: StockAdjustmentDto, user: RequestUser): Promise<StockAdjustmentResult> {
    const ids = dto.lines.map((l) => l.productId);
    assertUnique(ids, 'Product');
    for (const l of dto.lines) {
      if (dto.mode === 'counted' && D(l.quantity).lt(0)) {
        throw new BadRequestException('A counted quantity cannot be negative');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const products = await this.products(ids, tx);
      // Lock the balances being counted so the difference is computed on the current value.
      await tx.stockBalance.createMany({
        data: ids.map((productId) => ({ productId, warehouseId: dto.warehouseId, quantity: 0 })),
        skipDuplicates: true,
      });
      const warehouse = await tx.warehouse.findUnique({ where: { id: dto.warehouseId } });
      if (!warehouse) throw new NotFoundException('Unknown warehouse');
      const locked = await tx.$queryRaw<{ product_id: string; quantity: Prisma.Decimal }[]>`
        SELECT product_id::text AS product_id, quantity FROM stock_balances
        WHERE warehouse_id = ${dto.warehouseId}::uuid AND product_id = ANY(${ids}::uuid[])
        ORDER BY product_id FOR UPDATE`;
      const before = new Map(locked.map((r) => [r.product_id, D(r.quantity)]));

      const plan = dto.lines.map((l) => {
        const was = before.get(l.productId) ?? D(0);
        const diff = dto.mode === 'counted' ? round4(l.quantity).minus(was) : round4(l.quantity);
        return { line: l, was, diff };
      });
      const effective = plan.filter((p) => !p.diff.isZero());
      if (!effective.length) {
        throw new BadRequestException('Nothing to adjust: every line matches the current stock');
      }

      const reference = await this.sequences.next('STOCK_ADJUSTMENT', tx);
      const posted = await this.stock.post(
        effective.map<StockMoveInput>((p) => ({
          productId: p.line.productId,
          warehouseId: dto.warehouseId,
          type: 'ADJUSTMENT',
          quantity: p.diff,
          reference,
          reason: p.line.reason ?? dto.reason,
          sourceType: 'StockAdjustment',
        })),
        user,
        tx,
      );

      const cost = canCost(user);
      const lines = effective.map((p, i) => {
        const prod = products.get(p.line.productId)!;
        return {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          before: p.was.toFixed(),
          after: posted[i].balanceAfter.toFixed(),
          difference: p.diff.toFixed(),
          unitCost: cost ? posted[i].unitCost.toFixed(4) : null,
        };
      });
      await this.audit.log(
        user,
        'StockAdjustment',
        'post',
        null,
        {
          reference,
          warehouse: warehouse.code,
          mode: dto.mode,
          reason: dto.reason,
          lines: lines.map((l, i) => ({
            sku: l.sku,
            before: l.before,
            after: l.after,
            difference: l.difference,
            unitCost: posted[i].unitCost.toFixed(4),
          })),
        },
        { entityId: reference, tx },
      );
      return {
        reference,
        warehouseId: dto.warehouseId,
        lines,
        skipped: plan.length - effective.length,
      };
    });
  }

  // ── Transfers ─────────────────────────────────────────────────────────────

  async transfer(dto: StockTransferDto, user: RequestUser): Promise<StockTransferResult> {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException('Source and destination warehouses must differ');
    }
    const ids = dto.lines.map((l) => l.productId);
    assertUnique(ids, 'Product');
    for (const l of dto.lines) {
      if (D(l.quantity).lte(0)) throw new BadRequestException('Transfer quantities must be > 0');
    }

    return this.prisma.$transaction(async (tx) => {
      const products = await this.products(ids, tx);
      const whs = await tx.warehouse.findMany({
        where: { id: { in: [dto.fromWarehouseId, dto.toWarehouseId] } },
        select: { id: true, code: true },
      });
      if (whs.length !== 2) throw new NotFoundException('Unknown warehouse');
      const code = new Map(whs.map((w) => [w.id, w.code]));

      const reference = await this.sequences.next('STOCK_TRANSFER', tx);
      const transferId = randomUUID();
      const moves: StockMoveInput[] = [];
      for (const l of dto.lines) {
        const common = {
          productId: l.productId,
          reference,
          transferId,
          reason: dto.note ?? null,
          sourceType: 'StockTransfer',
          sourceId: transferId,
        };
        moves.push({
          ...common,
          warehouseId: dto.fromWarehouseId,
          type: 'TRANSFER_OUT',
          quantity: D(l.quantity).neg(),
        });
        moves.push({ ...common, warehouseId: dto.toWarehouseId, type: 'TRANSFER_IN', quantity: l.quantity });
      }
      const posted = await this.stock.post(moves, user, tx);

      const cost = canCost(user);
      const lines = dto.lines.map((l, i) => {
        const prod = products.get(l.productId)!;
        return {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          quantity: round4(l.quantity).toFixed(),
          unitCost: cost ? posted[i * 2].unitCost.toFixed(4) : null,
        };
      });
      await this.audit.log(
        user,
        'StockTransfer',
        'post',
        null,
        {
          reference,
          transferId,
          from: code.get(dto.fromWarehouseId) ?? null,
          to: code.get(dto.toWarehouseId) ?? null,
          note: dto.note ?? null,
          lines: lines.map((l, i) => ({
            sku: l.sku,
            quantity: l.quantity,
            unitCost: posted[i * 2].unitCost.toFixed(4),
          })),
        },
        { entityId: reference, tx },
      );
      return {
        reference,
        transferId,
        fromWarehouseId: dto.fromWarehouseId,
        toWarehouseId: dto.toWarehouseId,
        lines,
      };
    });
  }

  // ── Opening balances ──────────────────────────────────────────────────────

  async openingTemplate(user: RequestUser): Promise<Buffer> {
    const cost = canCost(user);
    const [warehouses, products] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
        select: { code: true, name: true, isDefault: true },
      }),
      this.prisma.product.findMany({
        where: { isActive: true },
        orderBy: { sku: 'asc' },
        take: MAX_OPENING_ROWS,
        select: { sku: true, name: true, averageCost: true, purchasePrice: true },
      }),
    ]);
    const defaultCode = warehouses.find((w) => w.isDefault)?.code ?? warehouses[0]?.code ?? '';
    const columns = [
      { header: 'sku', key: 'sku', width: 16 },
      { header: 'warehouse', key: 'warehouse', width: 12 },
      { header: 'quantity', key: 'quantity', width: 12, numFmt: '#,##0.####' },
      ...(cost ? [{ header: 'unit_cost', key: 'unit_cost', width: 12, numFmt: '#,##0.00##' }] : []),
      { header: 'name (info)', key: 'name', width: 32 },
    ];
    return writeWorkbook([
      {
        name: 'Opening stock',
        columns,
        rows: products.map((p) => ({
          sku: p.sku,
          warehouse: defaultCode,
          quantity: null,
          unit_cost: cost ? (p.averageCost.gt(0) ? p.averageCost : p.purchasePrice) : null,
          name: p.name,
        })),
      },
      {
        name: 'Warehouses',
        columns: [
          { header: 'code', key: 'code', width: 12 },
          { header: 'name', key: 'name', width: 30 },
          { header: 'default', key: 'isDefault', width: 10 },
        ],
        rows: warehouses.map((w) => ({ ...w, isDefault: w.isDefault ? 'yes' : '' })),
      },
    ]);
  }

  /**
   * Opening stock (go-live). Columns: sku, warehouse (code, empty = default), quantity (> 0),
   * unit_cost (optional, needs inventory.cost.view; default = current average cost, else the
   * purchase price). A product x warehouse that already has stock moves is refused (the
   * opening must be the first move). dryRun: preview only; otherwise the valid rows are posted
   * as OPENING moves in one transaction and the invalid ones are skipped.
   */
  async importOpening(buffer: Buffer, dryRun: boolean, user: RequestUser): Promise<StockOpeningReport> {
    const sheet = await readSheet(buffer, { maxRows: MAX_OPENING_ROWS });
    if (!sheet.rows.length) throw new BadRequestException('The file has no rows');
    for (const col of ['sku', 'quantity'] as const) {
      if (!sheet.headers.includes(col)) {
        throw new BadRequestException(
          `Missing column "${col}". Expected: ${STOCK_OPENING_COLUMNS.join(', ')}`,
        );
      }
    }
    const hasCost = sheet.headers.includes('unit_cost');
    const hasWarehouse = sheet.headers.includes('warehouse');
    if (hasCost && !canCost(user)) {
      throw new ForbiddenException('The unit_cost column requires inventory.cost.view: remove it from the file');
    }

    const skus = [...new Set(sheet.rows.map((r) => (r.values.sku ?? '').trim().toLowerCase()).filter(Boolean))];
    const [products, warehouses] = await Promise.all([
      this.prisma.product.findMany({
        where: { sku: { in: skus, mode: 'insensitive' } },
        select: { id: true, sku: true, name: true, averageCost: true, purchasePrice: true, isActive: true },
      }),
      this.prisma.warehouse.findMany({ select: { id: true, code: true, isActive: true, isDefault: true } }),
    ]);
    const bySku = new Map(products.map((p) => [p.sku.toLowerCase(), p]));
    const byCode = new Map(warehouses.map((w) => [w.code.toLowerCase(), w]));
    const defaultWh = warehouses.find((w) => w.isDefault && w.isActive);
    const existing = products.length
      ? await this.prisma.stockMove.groupBy({
          by: ['productId', 'warehouseId'],
          where: { productId: { in: products.map((p) => p.id) } },
        })
      : [];
    const hasMoves = new Set(existing.map((e) => `${e.productId}:${e.warehouseId}`));

    const seen = new Map<string, number>();
    const planned: { row: StockOpeningRow; move: StockMoveInput }[] = [];
    const rows: StockOpeningRow[] = sheet.rows.map(({ line, values }) => {
      const errors: string[] = [];
      const sku = (values.sku ?? '').trim();
      const whCode = hasWarehouse ? (values.warehouse ?? '').trim() : '';
      const qtyText = (values.quantity ?? '').trim().replace(/^(\d+),(\d+)$/, '$1.$2');
      const costText = hasCost ? (values.unit_cost ?? '').trim().replace(/^(\d+),(\d+)$/, '$1.$2') : '';

      const product = sku ? bySku.get(sku.toLowerCase()) : undefined;
      if (!sku) errors.push('sku is required');
      else if (!product) errors.push(`Unknown SKU "${sku}"`);

      const wh = whCode ? byCode.get(whCode.toLowerCase()) : defaultWh;
      if (whCode && !wh) errors.push(`Unknown warehouse "${whCode}"`);
      else if (!wh) errors.push('No default warehouse: fill the warehouse column');
      else if (!wh.isActive) errors.push(`Warehouse "${wh.code}" is inactive`);

      let qty: Prisma.Decimal | null = null;
      if (!DECIMAL.test(qtyText)) errors.push('quantity must be a number > 0 with up to 4 decimals');
      else if (D(qtyText).lte(0)) errors.push('quantity must be > 0');
      else qty = D(qtyText);

      let unitCost: Prisma.Decimal | null = null;
      if (costText) {
        if (!DECIMAL.test(costText)) errors.push('unit_cost must be a number >= 0 with up to 4 decimals');
        else unitCost = D(costText);
      } else if (product) {
        unitCost = product.averageCost.gt(0) ? product.averageCost : product.purchasePrice;
      }

      if (product && wh) {
        const key = `${product.id}:${wh.id}`;
        const first = seen.get(key);
        if (first !== undefined) errors.push(`Same product and warehouse as line ${first}`);
        else seen.set(key, line);
        if (hasMoves.has(key)) errors.push('This product already has stock moves in this warehouse');
      }

      const row: StockOpeningRow = {
        line,
        sku,
        productName: product?.name ?? null,
        warehouseCode: wh?.code ?? (whCode || null),
        quantity: qty ? qty.toFixed() : qtyText || null,
        unitCost: canCost(user) && unitCost ? unitCost.toFixed(4) : null,
        status: errors.length ? 'error' : 'valid',
        errors,
      };
      if (!errors.length && product && wh && qty) {
        planned.push({
          row,
          move: {
            productId: product.id,
            warehouseId: wh.id,
            type: 'OPENING',
            quantity: qty,
            unitCost: unitCost ?? 0,
            sourceType: 'OpeningBalance',
          },
        });
      }
      return row;
    });

    let reference: string | null = null;
    if (!dryRun && planned.length) {
      reference = `OPEN-${new Date().toISOString().slice(0, 10)}`;
      const ref = reference;
      await this.prisma.$transaction(
        async (tx) => {
          await this.stock.post(
            planned.map((p) => ({ ...p.move, reference: ref, reason: 'Opening balance' })),
            user,
            tx,
          );
          await this.audit.log(
            user,
            'StockOpening',
            'import',
            null,
            {
              reference: ref,
              rows: planned.map((p) => ({
                sku: p.row.sku,
                warehouse: p.row.warehouseCode,
                quantity: p.row.quantity,
                unitCost: D(p.move.unitCost ?? 0).toFixed(4),
              })),
            },
            { entityId: ref, tx },
          );
        },
        { timeout: 60_000 },
      );
    }

    const valid = rows.filter((r) => r.status === 'valid').length;
    return { dryRun, totals: { valid, error: rows.length - valid }, rows, reference };
  }
}
