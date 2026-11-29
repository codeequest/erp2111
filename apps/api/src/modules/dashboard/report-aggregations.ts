/**
 * Pure report aggregations (no database). Unit-tested in report-aggregations.spec.ts.
 * Rules: see packages/shared/src/reports.ts.
 */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ReportGranularity,
  ReportPeriod,
  ReportProfitCategoryRow,
  ReportProfitProductRow,
  ReportProfitRow,
  ReportSalesPoint,
  ReportTopProductRow,
} from '@erp/shared';
import { D, Num, round2, round4 } from '../../common/document-totals';

type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** Statuses of a validated (posted) document. */
export const VALID_STATUSES = ['POSTED', 'PARTIALLY_PAID', 'PAID'] as const;
/** Statuses of a document that still has something to pay. */
export const OPEN_STATUSES = ['POSTED', 'PARTIALLY_PAID'] as const;

export const MAX_RANGE_DAYS = 3660;
export const MAX_DAY_POINTS = 366;

export type SaleKind = 'CUSTOMER_INVOICE' | 'CUSTOMER_CREDIT_NOTE';

export interface SaleLineProduct {
  sku: string;
  name: string;
  unitCode: string;
  categoryId: string | null;
  categoryName: string | null;
}

/** One invoice / credit note line, as read from the database. */
export interface SaleLine {
  kind: SaleKind;
  productId: string | null;
  product: SaleLineProduct | null;
  quantity: Num;
  unitFactor: Num;
  unitCost: Num;
  lineTotal: Num;
  lineTax: Num;
}

/** One invoice / credit note header. */
export interface SaleDoc {
  kind: SaleKind;
  /** 'YYYY-MM-DD' */
  issueDate: string;
  total: Num;
  taxTotal: Num;
}

// ── Dates ────────────────────────────────────────────────────────────────────

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local calendar date of `now`, 'YYYY-MM-DD'. */
export function localDate(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** 'YYYY-MM-DD' of a UTC midnight Date (Prisma @db.Date). */
export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → UTC midnight Date, or null when not a real calendar date. */
export function parseDate(s: string): Date | null {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isoDate(d) === s ? d : null;
}

export function addDays(s: string, days: number): string {
  const d = parseDate(s)!;
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to)!.getTime() - parseDate(from)!.getTime()) / 86_400_000);
}

export function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01`;
}

/**
 * Same day count in the previous month: 2026-11-24 → { from: 2026-10-01, to: 2026-10-24 }
 * (clamped to the last day of the previous month: 03-31 → 02-28).
 */
export function previousMonthToDate(today: string): ReportPeriod {
  const [y, m, d] = today.split('-').map(Number);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const lastDay = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate();
  const prefix = `${prevY}-${pad(prevM)}`;
  return { from: `${prefix}-01`, to: `${prefix}-${pad(Math.min(d, lastDay))}` };
}

/** Validates from / to (defaults: start of the current month → today). Throws 400. */
export function resolvePeriod(
  q: { from?: string; to?: string },
  today: string,
  maxDays = MAX_RANGE_DAYS,
): ReportPeriod {
  const from = q.from || monthStart(today);
  const to = q.to || today;
  if (!parseDate(from)) throw new BadRequestException('from must be a valid date YYYY-MM-DD');
  if (!parseDate(to)) throw new BadRequestException('to must be a valid date YYYY-MM-DD');
  if (from > to) throw new BadRequestException('from must be on or before to');
  if (daysBetween(from, to) + 1 > maxDays) {
    throw new BadRequestException(`The period cannot exceed ${maxDays} days`);
  }
  return { from, to };
}

/** Every day ('YYYY-MM-DD') or month ('YYYY-MM') of the period, in order. */
export function periodKeys(period: ReportPeriod, granularity: ReportGranularity): string[] {
  const keys: string[] = [];
  if (granularity === 'day') {
    for (let d = period.from; d <= period.to; d = addDays(d, 1)) keys.push(d);
    return keys;
  }
  let [y, m] = period.from.split('-').map(Number);
  const end = period.to.slice(0, 7);
  for (;;) {
    const key = `${y}-${pad(m)}`;
    if (key > end) break;
    keys.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

// ── Amounts ──────────────────────────────────────────────────────────────────

const sign = (kind: SaleKind) => (kind === 'CUSTOMER_CREDIT_NOTE' ? -1 : 1);

/** Signed base quantity, net revenue (excl. tax and every discount) and cost of one line. */
export function lineFigures(l: SaleLine): { quantity: Dec; revenue: Dec; cost: Dec } {
  const s = sign(l.kind);
  const quantity = D(l.quantity).mul(D(l.unitFactor));
  return {
    quantity: quantity.mul(s),
    revenue: D(l.lineTotal).sub(D(l.lineTax)).mul(s),
    cost: quantity.mul(D(l.unitCost)).mul(s),
  };
}

/** Net sales of documents (credit notes subtract). */
export function netSales(docs: SaleDoc[]): Dec {
  return docs.reduce((sum, d) => sum.add(D(d.total).sub(D(d.taxTotal)).mul(sign(d.kind))), ZERO);
}

export function marginPct(revenue: Num, profit: Num): string | null {
  const r = D(revenue);
  if (r.isZero()) return null;
  return round2(D(profit).div(r).mul(100)).toFixed(2);
}

function profitRow(revenue: Dec, cost: Dec): ReportProfitRow {
  const rev = round2(revenue);
  const cst = round2(cost);
  const profit = rev.sub(cst);
  return {
    revenue: rev.toFixed(2),
    cost: cst.toFixed(2),
    profit: profit.toFixed(2),
    marginPct: marginPct(rev, profit),
  };
}

interface ProductAcc {
  productId: string;
  product: SaleLineProduct;
  quantity: Dec;
  revenue: Dec;
  cost: Dec;
}

function byProduct(lines: SaleLine[]): ProductAcc[] {
  const map = new Map<string, ProductAcc>();
  for (const l of lines) {
    if (!l.productId || !l.product) continue;
    const f = lineFigures(l);
    const acc = map.get(l.productId) ?? {
      productId: l.productId,
      product: l.product,
      quantity: ZERO,
      revenue: ZERO,
      cost: ZERO,
    };
    acc.quantity = acc.quantity.add(f.quantity);
    acc.revenue = acc.revenue.add(f.revenue);
    acc.cost = acc.cost.add(f.cost);
    map.set(l.productId, acc);
  }
  return [...map.values()];
}

const qtyString = (q: Dec) => round4(q).toString();

/** Best sellers: revenue desc, then quantity desc, then name. Products netting to zero are left out. */
export function topProducts(lines: SaleLine[], limit: number): ReportTopProductRow[] {
  return byProduct(lines)
    .filter((a) => !a.quantity.isZero() || !a.revenue.isZero())
    .sort(
      (a, b) =>
        b.revenue.cmp(a.revenue) ||
        b.quantity.cmp(a.quantity) ||
        a.product.name.localeCompare(b.product.name),
    )
    .slice(0, limit)
    .map((a) => ({
      productId: a.productId,
      sku: a.product.sku,
      name: a.product.name,
      unitCode: a.product.unitCode,
      quantity: qtyString(a.quantity),
      revenue: round2(a.revenue).toFixed(2),
    }));
}

/** Profit per product: profit desc, then name. */
export function profitByProduct(lines: SaleLine[]): {
  rows: ReportProfitProductRow[];
  totals: ReportProfitRow;
} {
  const accs = byProduct(lines).filter(
    (a) => !a.quantity.isZero() || !a.revenue.isZero() || !a.cost.isZero(),
  );
  const rows = accs
    .map((a) => ({
      productId: a.productId,
      sku: a.product.sku,
      name: a.product.name,
      unitCode: a.product.unitCode,
      categoryName: a.product.categoryName,
      quantity: qtyString(a.quantity),
      ...profitRow(a.revenue, a.cost),
    }))
    .sort((a, b) => D(b.profit).cmp(D(a.profit)) || a.name.localeCompare(b.name));
  return { rows, totals: totalsOf(rows) };
}

/** Profit per category (null = no category): profit desc, then name. */
export function profitByCategory(lines: SaleLine[]): {
  rows: ReportProfitCategoryRow[];
  totals: ReportProfitRow;
} {
  const map = new Map<
    string,
    { categoryId: string | null; categoryName: string | null; products: Set<string>; revenue: Dec; cost: Dec }
  >();
  for (const a of byProduct(lines)) {
    if (a.quantity.isZero() && a.revenue.isZero() && a.cost.isZero()) continue;
    const key = a.product.categoryId ?? '';
    const acc = map.get(key) ?? {
      categoryId: a.product.categoryId,
      categoryName: a.product.categoryName,
      products: new Set<string>(),
      revenue: ZERO,
      cost: ZERO,
    };
    acc.products.add(a.productId);
    acc.revenue = acc.revenue.add(a.revenue);
    acc.cost = acc.cost.add(a.cost);
    map.set(key, acc);
  }
  const rows = [...map.values()]
    .map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      productCount: c.products.size,
      ...profitRow(c.revenue, c.cost),
    }))
    .sort(
      (a, b) =>
        D(b.profit).cmp(D(a.profit)) || (a.categoryName ?? '').localeCompare(b.categoryName ?? ''),
    );
  return { rows, totals: totalsOf(rows) };
}

/** Totals = sum of the (rounded) rows, so the table adds up. */
function totalsOf(rows: ReportProfitRow[]): ReportProfitRow {
  const revenue = rows.reduce((s, r) => s.add(D(r.revenue)), ZERO);
  const cost = rows.reduce((s, r) => s.add(D(r.cost)), ZERO);
  return profitRow(revenue, cost);
}

/** Zero-filled revenue series. invoiceCount counts invoices only (not credit notes). */
export function salesSeries(
  docs: SaleDoc[],
  period: ReportPeriod,
  granularity: ReportGranularity,
): { points: ReportSalesPoint[]; total: string } {
  const keys = periodKeys(period, granularity);
  const acc = new Map(keys.map((k) => [k, { revenue: ZERO, invoiceCount: 0 }]));
  for (const d of docs) {
    if (d.issueDate < period.from || d.issueDate > period.to) continue;
    const key = granularity === 'day' ? d.issueDate : d.issueDate.slice(0, 7);
    const p = acc.get(key);
    if (!p) continue;
    p.revenue = p.revenue.add(D(d.total).sub(D(d.taxTotal)).mul(sign(d.kind)));
    if (d.kind === 'CUSTOMER_INVOICE') p.invoiceCount += 1;
  }
  const points = keys.map((k) => {
    const p = acc.get(k)!;
    return { period: k, revenue: round2(p.revenue).toFixed(2), invoiceCount: p.invoiceCount };
  });
  const total = points.reduce((s, p) => s.add(D(p.revenue)), ZERO);
  return { points, total: total.toFixed(2) };
}

// ── Receivables / payables ───────────────────────────────────────────────────

export interface OpenDocGroup {
  type: string;
  total: Num;
  amountPaid: Num;
  count: number;
}

/**
 * Outstanding amount: Σ (total − amountPaid) of `positive` types minus that of `negative` types.
 * count = number of `positive` documents.
 */
export function outstanding(
  groups: OpenDocGroup[],
  positive: string[],
  negative: string[] = [],
): { amount: string; count: number } {
  let amount = ZERO;
  let count = 0;
  for (const g of groups) {
    const due = D(g.total).sub(D(g.amountPaid));
    if (positive.includes(g.type)) {
      amount = amount.add(due);
      count += g.count;
    } else if (negative.includes(g.type)) {
      amount = amount.sub(due);
    }
  }
  return { amount: round2(amount).toFixed(2), count };
}
