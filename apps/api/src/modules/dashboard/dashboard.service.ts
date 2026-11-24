import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  DashboardSummary,
  DashLowStockAlert,
  ReportGranularity,
  ReportLowStock,
  ReportPeriod,
  ReportProfitByCategory,
  ReportProfitByProduct,
  ReportQuery,
  ReportSalesOverTime,
  ReportTopProducts,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { RequestUser } from '../../common/types/request-user';
import {
  isoDate,
  localDate,
  MAX_DAY_POINTS,
  monthStart,
  netSales,
  OPEN_STATUSES,
  outstanding,
  parseDate,
  previousMonthToDate,
  profitByCategory,
  profitByProduct,
  resolvePeriod,
  salesSeries,
  topProducts,
  VALID_STATUSES,
  type SaleDoc,
  type SaleLine,
} from './report-aggregations';

const SALE_TYPES = ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] as const;
const DASH_ALERTS = 5;

/** Throws 403 unless the user may see costs (profit reports). */
export function assertCostView(user: Pick<RequestUser, 'permissions'>): void {
  if (!user.permissions.has('inventory.cost.view')) {
    throw new ForbiddenException('Missing permission: inventory.cost.view');
  }
}

/**
 * Dashboard figures and reports (T12). Read-only: reads invoices, products and stock of other modules.
 * Aggregations are pure functions in report-aggregations.ts.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /** Overridable in tests. */
  protected now(): Date {
    return new Date();
  }

  today(): string {
    return localDate(this.now());
  }

  private async currency(): Promise<string> {
    const s = await this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } });
    return s?.currency ?? 'USD';
  }

  private dateRange(p: ReportPeriod) {
    return { gte: parseDate(p.from)!, lte: parseDate(p.to)! };
  }

  // ── Reads ──────────────────────────────────────────────────────────────────

  private async saleDocs(p: ReportPeriod): Promise<SaleDoc[]> {
    const docs = await this.prisma.invoice.findMany({
      where: { type: { in: [...SALE_TYPES] }, status: { in: [...VALID_STATUSES] }, issueDate: this.dateRange(p) },
      select: { type: true, issueDate: true, total: true, taxTotal: true },
    });
    return docs.map((d) => ({
      kind: d.type as SaleDoc['kind'],
      issueDate: isoDate(d.issueDate),
      total: d.total,
      taxTotal: d.taxTotal,
    }));
  }

  private async saleLines(p: ReportPeriod): Promise<SaleLine[]> {
    const lines = await this.prisma.invoiceLine.findMany({
      where: {
        invoice: { type: { in: [...SALE_TYPES] }, status: { in: [...VALID_STATUSES] }, issueDate: this.dateRange(p) },
      },
      select: {
        productId: true,
        quantity: true,
        unitFactor: true,
        unitCost: true,
        lineTotal: true,
        lineTax: true,
        invoice: { select: { type: true } },
        product: {
          select: {
            sku: true,
            name: true,
            baseUnit: { select: { code: true } },
            category: { select: { id: true, name: true } },
          },
        },
      },
    });
    return lines.map((l) => ({
      kind: l.invoice.type as SaleLine['kind'],
      productId: l.productId,
      product: l.product
        ? {
            sku: l.product.sku,
            name: l.product.name,
            unitCode: l.product.baseUnit.code,
            categoryId: l.product.category?.id ?? null,
            categoryName: l.product.category?.name ?? null,
          }
        : null,
      quantity: l.quantity,
      unitFactor: l.unitFactor,
      unitCost: l.unitCost,
      lineTotal: l.lineTotal,
      lineTax: l.lineTax,
    }));
  }

  private async openDocGroups(types: string[]) {
    const groups = await this.prisma.invoice.groupBy({
      by: ['type'],
      where: { type: { in: types as Prisma.EnumInvoiceTypeFilter['in'] }, status: { in: [...OPEN_STATUSES] } },
      _sum: { total: true, amountPaid: true },
      _count: { _all: true },
    });
    return groups.map((g) => ({
      type: g.type,
      total: g._sum.total ?? 0,
      amountPaid: g._sum.amountPaid ?? 0,
      count: g._count._all,
    }));
  }

  /** Low-stock products, most recently moved first. */
  async lowStockAlerts(limit?: number): Promise<{ count: number; items: DashLowStockAlert[] }> {
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        sku: string;
        name: string;
        unit_code: string;
        min_stock: Prisma.Decimal;
        on_hand: Prisma.Decimal;
        last_move_at: Date | null;
      }[]
    >`
      SELECT p.id, p.sku, p.name, u.code AS unit_code, p.min_stock,
             COALESCE(b.on_hand, 0) AS on_hand, m.last_move_at
      FROM products p
      JOIN units u ON u.id = p.base_unit_id
      LEFT JOIN (SELECT product_id, SUM(quantity) AS on_hand FROM stock_balances GROUP BY product_id) b
        ON b.product_id = p.id
      LEFT JOIN (SELECT product_id, MAX(created_at) AS last_move_at FROM stock_moves GROUP BY product_id) m
        ON m.product_id = p.id
      WHERE p.is_active AND p.min_stock > 0 AND COALESCE(b.on_hand, 0) < p.min_stock
      ORDER BY m.last_move_at DESC NULLS LAST, p.name, p.id`;
    const items = (limit ? rows.slice(0, limit) : rows).map((r) => ({
      id: r.id,
      sku: r.sku,
      name: r.name,
      unitCode: r.unit_code,
      stockOnHand: new Prisma.Decimal(r.on_hand).toString(),
      minStock: new Prisma.Decimal(r.min_stock).toString(),
      lastMoveAt: r.last_move_at ? r.last_move_at.toISOString() : null,
    }));
    return { count: rows.length, items };
  }

  // ── Summary ────────────────────────────────────────────────────────────────

  async summary(user: Pick<RequestUser, 'permissions'>): Promise<DashboardSummary> {
    const today = this.today();
    const can = (p: Parameters<typeof user.permissions.has>[0]) => user.permissions.has(p);
    const out: DashboardSummary = { currency: await this.currency(), today };

    if (can('invoicing.invoice.read')) {
      const prev = previousMonthToDate(today);
      const [month, prevDocs, groups] = await Promise.all([
        this.saleDocs({ from: monthStart(today), to: today }),
        this.saleDocs(prev),
        this.openDocGroups([...SALE_TYPES]),
      ]);
      out.salesToday = netSales(month.filter((d) => d.issueDate === today)).toFixed(2);
      out.salesMonth = netSales(month).toFixed(2);
      out.salesPrevMonthToDate = netSales(prevDocs).toFixed(2);
      out.salesByDay = salesSeries(month, { from: monthStart(today), to: today }, 'day').points;
      out.receivables = outstanding(groups, ['CUSTOMER_INVOICE'], ['CUSTOMER_CREDIT_NOTE']);
    }
    if (can('invoicing.bill.read')) {
      out.payables = outstanding(await this.openDocGroups(['SUPPLIER_BILL']), ['SUPPLIER_BILL']);
    }
    if (can('inventory.stock.read')) {
      out.lowStock = await this.lowStockAlerts(DASH_ALERTS);
    }
    return out;
  }

  // ── Reports ────────────────────────────────────────────────────────────────

  async topProducts(q: ReportQuery, defaultLimit = 50): Promise<ReportTopProducts> {
    const period = resolvePeriod(q, this.today());
    const [currency, lines] = await Promise.all([this.currency(), this.saleLines(period)]);
    return { period, currency, rows: topProducts(lines, q.limit ?? defaultLimit) };
  }

  async profitByProduct(q: ReportQuery, user: Pick<RequestUser, 'permissions'>): Promise<ReportProfitByProduct> {
    assertCostView(user);
    const period = resolvePeriod(q, this.today());
    const [currency, lines] = await Promise.all([this.currency(), this.saleLines(period)]);
    return { period, currency, ...profitByProduct(lines) };
  }

  async profitByCategory(q: ReportQuery, user: Pick<RequestUser, 'permissions'>): Promise<ReportProfitByCategory> {
    assertCostView(user);
    const period = resolvePeriod(q, this.today());
    const [currency, lines] = await Promise.all([this.currency(), this.saleLines(period)]);
    return { period, currency, ...profitByCategory(lines) };
  }

  async salesOverTime(q: ReportQuery): Promise<ReportSalesOverTime> {
    const granularity: ReportGranularity = q.granularity ?? 'day';
    const period = resolvePeriod(q, this.today(), granularity === 'day' ? MAX_DAY_POINTS : undefined);
    const [currency, docs] = await Promise.all([this.currency(), this.saleDocs(period)]);
    return { period, currency, granularity, ...salesSeries(docs, period, granularity) };
  }

  async lowStock(): Promise<ReportLowStock> {
    return { rows: (await this.lowStockAlerts()).items };
  }
}
