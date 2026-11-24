/**
 * Read side of the stock engine: levels (product x warehouse) and the stock ledger, with their
 * Excel exports. Cost fields are null without inventory.cost.view.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  StockLevelPage,
  StockLevelRow,
  StockMovePage,
  StockMoveRow,
  StockMoveTypeCode,
} from '@erp/shared';
import { D, round2 } from '../../common/document-totals';
import { writeWorkbook, WorkbookColumn } from '../../common/excel';
import { RequestUser } from '../../common/types/request-user';
import { PrismaService } from '../../prisma/prisma.service';
import { StockLevelQueryDto, StockMoveQueryDto } from './dto/stock.dto';

const MAX_EXPORT_ROWS = 50_000;
const MONEY = '#,##0.00##';
const QTY = '#,##0.####';

interface LevelSqlRow {
  product_id: string;
  sku: string;
  name: string;
  category_name: string | null;
  unit_code: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  quantity: Prisma.Decimal;
  min_stock: Prisma.Decimal;
  average_cost: Prisma.Decimal;
}

interface MoveSqlRow {
  id: string;
  created_at: Date;
  type: StockMoveTypeCode;
  product_id: string;
  sku: string;
  product_name: string;
  unit_code: string;
  warehouse_id: string;
  warehouse_code: string;
  quantity: Prisma.Decimal;
  balance_after: Prisma.Decimal;
  unit_cost: Prisma.Decimal;
  reference: string | null;
  reason: string | null;
  source_type: string | null;
  source_id: string | null;
  transfer_id: string | null;
  created_by: string | null;
}

const canCost = (user: RequestUser) => user.permissions.has('inventory.cost.view');
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

@Injectable()
export class StockQueryService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Levels ────────────────────────────────────────────────────────────────

  private levelWhere(q: StockLevelQueryDto): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    const qty = Prisma.sql`COALESCE(b.quantity, 0)`;
    // Inactive products / warehouses only show while they still hold stock.
    parts.push(Prisma.sql`((p.is_active AND w.is_active) OR ${qty} <> 0)`);
    if (q.search) {
      const s = like(q.search);
      parts.push(
        Prisma.sql`(p.name ILIKE ${s} OR p.sku ILIKE ${s} OR COALESCE(p.barcode, '') ILIKE ${s})`,
      );
    }
    if (q.categoryId) {
      parts.push(Prisma.sql`p.category_id IN (
        WITH RECURSIVE tree AS (
          SELECT id FROM categories WHERE id = ${q.categoryId}::uuid
          UNION ALL SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id
        ) SELECT id FROM tree)`);
    }
    if (q.warehouseId) parts.push(Prisma.sql`w.id = ${q.warehouseId}::uuid`);
    if (q.lowStock) {
      parts.push(Prisma.sql`(p.min_stock > 0 AND ${qty} <= p.min_stock AND p.is_active)`);
    } else if (!q.includeZero) {
      parts.push(Prisma.sql`${qty} <> 0`);
    }
    return Prisma.join(parts, ' AND ');
  }

  private levelFrom = Prisma.sql`
    FROM products p
    CROSS JOIN warehouses w
    LEFT JOIN stock_balances b ON b.product_id = p.id AND b.warehouse_id = w.id
    LEFT JOIN categories c ON c.id = p.category_id
    JOIN units u ON u.id = p.base_unit_id`;

  private async levelRows(q: StockLevelQueryDto, limit: number, offset: number) {
    return this.prisma.$queryRaw<LevelSqlRow[]>`
      SELECT p.id::text AS product_id, p.sku, p.name, c.name AS category_name, u.code AS unit_code,
             w.id::text AS warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
             COALESCE(b.quantity, 0) AS quantity, p.min_stock, p.average_cost
      ${this.levelFrom}
      WHERE ${this.levelWhere(q)}
      ORDER BY p.name, p.sku, w.is_default DESC, w.code
      LIMIT ${limit} OFFSET ${offset}`;
  }

  private toLevel(r: LevelSqlRow, cost: boolean): StockLevelRow {
    const qty = D(r.quantity);
    const min = D(r.min_stock);
    return {
      productId: r.product_id,
      sku: r.sku,
      name: r.name,
      categoryName: r.category_name,
      unitCode: r.unit_code,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      warehouseName: r.warehouse_name,
      quantity: qty.toFixed(),
      minStock: min.toFixed(),
      low: min.gt(0) && qty.lte(min),
      averageCost: cost ? D(r.average_cost).toFixed(4) : null,
      value: cost ? round2(qty.times(r.average_cost)).toFixed(2) : null,
    };
  }

  async levels(q: StockLevelQueryDto, user: RequestUser): Promise<StockLevelPage> {
    const cost = canCost(user);
    const [rows, agg] = await Promise.all([
      this.levelRows(q, q.pageSize, (q.page - 1) * q.pageSize),
      this.prisma.$queryRaw<{ count: bigint; quantity: Prisma.Decimal | null; value: Prisma.Decimal | null }[]>`
        SELECT COUNT(*) AS count, SUM(COALESCE(b.quantity, 0)) AS quantity,
               SUM(COALESCE(b.quantity, 0) * p.average_cost) AS value
        ${this.levelFrom}
        WHERE ${this.levelWhere(q)}`,
    ]);
    const a = agg[0];
    return {
      items: rows.map((r) => this.toLevel(r, cost)),
      total: Number(a?.count ?? 0),
      page: q.page,
      pageSize: q.pageSize,
      totals: {
        quantity: D(a?.quantity ?? 0).toFixed(),
        value: cost ? round2(a?.value ?? 0).toFixed(2) : null,
      },
    };
  }

  async levelsXlsx(q: StockLevelQueryDto, user: RequestUser): Promise<Buffer> {
    const cost = canCost(user);
    const rows = (await this.levelRows(q, MAX_EXPORT_ROWS, 0)).map((r) => this.toLevel(r, cost));
    const columns: WorkbookColumn[] = [
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Product', key: 'name', width: 32 },
      { header: 'Category', key: 'categoryName', width: 24 },
      { header: 'Warehouse', key: 'warehouseCode', width: 12 },
      { header: 'Unit', key: 'unitCode', width: 8 },
      { header: 'Quantity', key: 'quantity', numFmt: QTY },
      { header: 'Min stock', key: 'minStock', numFmt: QTY },
      { header: 'Low', key: 'low', width: 8 },
    ];
    if (cost) {
      columns.push(
        { header: 'Average cost', key: 'averageCost', numFmt: MONEY, width: 14 },
        { header: 'Value', key: 'value', numFmt: MONEY, width: 14 },
      );
    }
    return writeWorkbook([
      {
        name: 'Stock levels',
        columns,
        rows: rows.map((r) => ({
          ...r,
          quantity: D(r.quantity),
          minStock: D(r.minStock),
          low: r.low ? 'yes' : '',
          averageCost: r.averageCost === null ? null : D(r.averageCost),
          value: r.value === null ? null : D(r.value),
        })),
      },
    ]);
  }

  // ── Ledger ────────────────────────────────────────────────────────────────

  /** Filters applied before the running balance (they keep whole product x warehouse series). */
  private seriesWhere(q: StockMoveQueryDto): Prisma.Sql {
    const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (q.productId) parts.push(Prisma.sql`m.product_id = ${q.productId}::uuid`);
    if (q.warehouseId) parts.push(Prisma.sql`m.warehouse_id = ${q.warehouseId}::uuid`);
    return Prisma.join(parts, ' AND ');
  }

  /** Filters applied after the running balance. */
  private moveWhere(q: StockMoveQueryDto, alias: 's' | 'm' = 's'): Prisma.Sql {
    const a = Prisma.raw(alias);
    const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (q.type) parts.push(Prisma.sql`${a}.type::text = ${q.type}`);
    if (q.from) parts.push(Prisma.sql`${a}.created_at >= ${q.from}::date`);
    if (q.to) parts.push(Prisma.sql`${a}.created_at < (${q.to}::date + 1)`);
    if (q.reference) parts.push(Prisma.sql`${a}.reference ILIKE ${like(q.reference)}`);
    return Prisma.join(parts, ' AND ');
  }

  private series(q: StockMoveQueryDto) {
    return Prisma.sql`(
      SELECT m.*, SUM(m.quantity) OVER (
        PARTITION BY m.product_id, m.warehouse_id ORDER BY m.created_at, m.id
      ) AS balance_after
      FROM stock_moves m WHERE ${this.seriesWhere(q)}
    ) s`;
  }

  private async moveRows(q: StockMoveQueryDto, limit: number, offset: number) {
    return this.prisma.$queryRaw<MoveSqlRow[]>`
      SELECT s.id::text AS id, s.created_at, s.type::text AS type,
             s.product_id::text AS product_id, p.sku, p.name AS product_name, un.code AS unit_code,
             s.warehouse_id::text AS warehouse_id, w.code AS warehouse_code,
             s.quantity, s.balance_after, s.unit_cost, s.reference, s.reason,
             s.source_type, s.source_id::text AS source_id, s.transfer_id::text AS transfer_id,
             us.full_name AS created_by
      FROM ${this.series(q)}
      JOIN products p ON p.id = s.product_id
      JOIN units un ON un.id = p.base_unit_id
      JOIN warehouses w ON w.id = s.warehouse_id
      LEFT JOIN users us ON us.id = s.created_by_id
      WHERE ${this.moveWhere(q)}
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT ${limit} OFFSET ${offset}`;
  }

  private toMove(r: MoveSqlRow, cost: boolean): StockMoveRow {
    return {
      id: r.id,
      createdAt: r.created_at.toISOString(),
      type: r.type,
      productId: r.product_id,
      sku: r.sku,
      productName: r.product_name,
      unitCode: r.unit_code,
      warehouseId: r.warehouse_id,
      warehouseCode: r.warehouse_code,
      quantity: D(r.quantity).toFixed(),
      balanceAfter: D(r.balance_after).toFixed(),
      unitCost: cost ? D(r.unit_cost).toFixed(4) : null,
      value: cost ? round2(D(r.quantity).times(r.unit_cost)).toFixed(2) : null,
      reference: r.reference,
      reason: r.reason,
      sourceType: r.source_type,
      sourceId: r.source_id,
      transferId: r.transfer_id,
      createdBy: r.created_by,
    };
  }

  async moves(q: StockMoveQueryDto, user: RequestUser): Promise<StockMovePage> {
    const cost = canCost(user);
    const [rows, count] = await Promise.all([
      this.moveRows(q, q.pageSize, (q.page - 1) * q.pageSize),
      this.prisma.$queryRaw<{ count: bigint }[]>`
        SELECT COUNT(*) AS count FROM stock_moves m
        WHERE ${this.seriesWhere(q)} AND ${this.moveWhere(q, 'm')}`,
    ]);
    return {
      items: rows.map((r) => this.toMove(r, cost)),
      total: Number(count[0]?.count ?? 0),
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async movesXlsx(q: StockMoveQueryDto, user: RequestUser): Promise<Buffer> {
    const cost = canCost(user);
    const rows = (await this.moveRows(q, MAX_EXPORT_ROWS, 0)).map((r) => this.toMove(r, cost));
    const columns: WorkbookColumn[] = [
      { header: 'Date', key: 'createdAt', numFmt: 'yyyy-mm-dd hh:mm', width: 18 },
      { header: 'Type', key: 'type', width: 16 },
      { header: 'Reference', key: 'reference', width: 18 },
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Product', key: 'productName', width: 32 },
      { header: 'Warehouse', key: 'warehouseCode', width: 12 },
      { header: 'Unit', key: 'unitCode', width: 8 },
      { header: 'Quantity', key: 'quantity', numFmt: QTY },
      { header: 'Balance after', key: 'balanceAfter', numFmt: QTY, width: 14 },
    ];
    if (cost) {
      columns.push(
        { header: 'Unit cost', key: 'unitCost', numFmt: MONEY, width: 12 },
        { header: 'Value', key: 'value', numFmt: MONEY, width: 14 },
      );
    }
    columns.push(
      { header: 'Reason', key: 'reason', width: 30 },
      { header: 'User', key: 'createdBy', width: 20 },
    );
    return writeWorkbook([
      {
        name: 'Stock ledger',
        columns,
        rows: rows.map((r) => ({
          ...r,
          createdAt: new Date(r.createdAt),
          quantity: D(r.quantity),
          balanceAfter: D(r.balanceAfter),
          unitCost: r.unitCost === null ? null : D(r.unitCost),
          value: r.value === null ? null : D(r.value),
        })),
      },
    ]);
  }
}
