/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 */

// ═════════════════════════════════════════════════════════════════════════════
// T12 — Dashboard and reports (prefix /api/v1/dashboard)
// ═════════════════════════════════════════════════════════════════════════════
/**
 *  - GET /summary                                   DashboardSummary            [dashboard.summary.view]
 *        Each figure is present only with the permission of its module, otherwise the key is absent:
 *          salesToday, salesMonth, salesPrevMonthToDate, salesByDay, receivables   invoicing.invoice.read
 *          payables                                 invoicing.bill.read
 *          lowStock                                 inventory.stock.read
 *  - GET /low-stock                                 LowStockSummary (products module type) [dashboard.summary.view]
 *  - GET /top-products?from=&to=&limit=             ReportTopProducts (default: this month, 5 rows) [dashboard.summary.view]
 *
 *  Reports [dashboard.reports.view]. Query ReportQuery: from / to 'YYYY-MM-DD' (inclusive, default: first day
 *  of the current month → today; from <= to; at most 3660 days). Each report has an Excel twin `<route>/export`
 *  (same query + lang=en|fr|ar for the column headers) answering an .xlsx download.
 *  - GET /reports/top-products?limit=               ReportTopProducts (limit 1–500, default 50)
 *  - GET /reports/profit-by-product                 ReportProfitByProduct   + inventory.cost.view (403 without)
 *  - GET /reports/profit-by-category                ReportProfitByCategory  + inventory.cost.view (403 without)
 *  - GET /reports/sales-over-time?granularity=day|month   ReportSalesOverTime (one point per day / month of the
 *        range, zero-filled; day granularity limited to 366 days, 400 otherwise)
 *  - GET /reports/low-stock                         ReportLowStock (no date filter; from / to ignored)
 *
 * Rules
 *  - Sales = customer invoices POSTED / PARTIALLY_PAID / PAID minus customer credit notes in the same statuses,
 *    dated by issueDate. Amounts are net of tax and of every discount (line amount = lineTotal − lineTax).
 *  - Quantities are in the product's base unit: quantity × unitFactor. Cost = quantity × unitFactor × unitCost.
 *    Profit = revenue − cost; margin % = profit / revenue × 100 (null when revenue is 0).
 *  - Lines without a product (services, fees) count in sales totals (summary, sales over time) but not in the
 *    product / category reports.
 *  - Receivables = Σ (total − amountPaid) of posted / partially paid customer invoices minus the same for
 *    customer credit notes. Payables = Σ (total − amountPaid) of posted / partially paid supplier bills.
 *  - Low stock = active products with minStock > 0 whose total stock (all warehouses) < minStock,
 *    most recently moved first.
 *  - Amounts are in the company currency (`currency`).
 * Errors: 400 validation ({ message: string | string[] }), 403 missing permission.
 */

export const REPORT_KEYS = [
  'top-products',
  'profit-by-product',
  'profit-by-category',
  'sales-over-time',
  'low-stock',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

/** Reports that show cost and profit (need inventory.cost.view). */
export const COST_REPORT_KEYS: readonly ReportKey[] = ['profit-by-product', 'profit-by-category'];

export const REPORT_GRANULARITIES = ['day', 'month'] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

export interface ReportQuery {
  from?: string;
  to?: string;
  granularity?: ReportGranularity;
  limit?: number;
  /** Excel exports only: language of the column headers */
  lang?: 'en' | 'fr' | 'ar';
}

/** Resolved period, echoed by every dated report. */
export interface ReportPeriod {
  from: string;
  to: string;
}

// ── Dashboard summary ────────────────────────────────────────────────────────

export interface DashLowStockAlert {
  id: string;
  sku: string;
  name: string;
  unitCode: string;
  stockOnHand: string;
  minStock: string;
  /** Last stock move of the product (ISO), null when it never moved */
  lastMoveAt: string | null;
}

export interface DashboardSummary {
  currency: string;
  /** Server date used for "today" and "this month", 'YYYY-MM-DD' */
  today: string;
  salesToday?: string;
  salesMonth?: string;
  /** Sales of the previous month over the same number of days (for a variation) */
  salesPrevMonthToDate?: string;
  /** Daily net sales of the current month (1st → today, zero-filled), for the dashboard chart */
  salesByDay?: ReportSalesPoint[];
  receivables?: { amount: string; count: number };
  payables?: { amount: string; count: number };
  /** Count + the 5 most recent alerts */
  lowStock?: { count: number; items: DashLowStockAlert[] };
}

// ── Reports ──────────────────────────────────────────────────────────────────

export interface ReportTopProductRow {
  productId: string;
  sku: string;
  name: string;
  unitCode: string;
  /** Net quantity sold, base unit */
  quantity: string;
  /** Net revenue (excl. tax) */
  revenue: string;
}

export interface ReportTopProducts {
  period: ReportPeriod;
  currency: string;
  rows: ReportTopProductRow[];
}

export interface ReportProfitRow {
  revenue: string;
  cost: string;
  profit: string;
  /** null when revenue is 0 */
  marginPct: string | null;
}

export interface ReportProfitProductRow extends ReportProfitRow {
  productId: string;
  sku: string;
  name: string;
  unitCode: string;
  categoryName: string | null;
  quantity: string;
}

export interface ReportProfitByProduct {
  period: ReportPeriod;
  currency: string;
  rows: ReportProfitProductRow[];
  totals: ReportProfitRow;
}

export interface ReportProfitCategoryRow extends ReportProfitRow {
  /** null = products without a category */
  categoryId: string | null;
  categoryName: string | null;
  productCount: number;
}

export interface ReportProfitByCategory {
  period: ReportPeriod;
  currency: string;
  rows: ReportProfitCategoryRow[];
  totals: ReportProfitRow;
}

export interface ReportSalesPoint {
  /** 'YYYY-MM-DD' (day) or 'YYYY-MM' (month) */
  period: string;
  /** Net revenue (excl. tax) */
  revenue: string;
  /** Number of invoices issued in the period (credit notes not counted) */
  invoiceCount: number;
}

export interface ReportSalesOverTime {
  period: ReportPeriod;
  currency: string;
  granularity: ReportGranularity;
  points: ReportSalesPoint[];
  total: string;
}

export interface ReportLowStock {
  rows: DashLowStockAlert[];
}
