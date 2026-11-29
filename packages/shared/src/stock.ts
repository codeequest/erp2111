/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 *
 * T5 — Stock engine: levels, ledger, adjustments, transfers, opening balances.
 * Quantities are always in the product's base unit. Costs are per base unit.
 * Cost fields (averageCost, unitCost, value...) are null without inventory.cost.view.
 *
 * Endpoints (all under /api, JSON unless stated; errors use Nest's { statusCode, message }):
 *
 *   GET  inventory/stock/levels             StockLevelQuery -> StockLevelPage            [stock.read]
 *          one row per product x warehouse. Default: rows with a non-zero quantity.
 *          lowStock=true: rows whose quantity <= product minStock (minStock > 0), zero rows included.
 *   GET  inventory/stock/levels/export      same filters, no paging -> .xlsx               [stock.read]
 *   GET  inventory/stock/moves              StockMoveQuery -> StockMovePage               [stock.read]
 *          newest first; balanceAfter = running balance of that product in that warehouse.
 *   GET  inventory/stock/moves/export       same filters, no paging -> .xlsx (max 50 000 rows) [stock.read]
 *   POST inventory/stock/adjustments        StockAdjustmentInput -> StockAdjustmentResult (201) [stock.adjust]
 *          number ADJ-… ; reason required ; lines with a zero difference are skipped (400 if all are).
 *   POST inventory/stock/transfers          StockTransferInput -> StockTransferResult (201) [stock.transfer]
 *          number TRF-… ; one TRANSFER_OUT + one TRANSFER_IN per line, same transferId, at average cost.
 *   GET  inventory/stock/opening-balances/template   .xlsx template                         [stock.adjust]
 *   POST inventory/stock/opening-balances?dryRun=true  multipart "file" (.xlsx, max 5 000 rows)
 *          -> StockOpeningReport. dryRun=true (default) = preview; dryRun=false = valid rows written
 *          in ONE transaction (OPENING moves, average cost recomputed), invalid rows skipped.
 *          A unit_cost column needs inventory.cost.view (403).                            [stock.adjust]
 *
 * Errors: 400 validation, 403 missing permission, 404 unknown product / warehouse,
 *         422 insufficient stock (negative stock not allowed in the company settings).
 */

export const STOCK_MOVE_TYPES = [
  'OPENING',
  'RECEIPT',
  'DELIVERY',
  'ADJUSTMENT',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'CUSTOMER_RETURN',
] as const;
export type StockMoveTypeCode = (typeof STOCK_MOVE_TYPES)[number];

// ── Levels ──────────────────────────────────────────────────────────────────

export interface StockLevelQuery {
  /** Name, SKU or barcode */
  search?: string;
  categoryId?: string;
  warehouseId?: string;
  lowStock?: boolean;
  /** Also list product x warehouse pairs with a zero quantity */
  includeZero?: boolean;
  page?: number;
  /** 1..100, default 25 */
  pageSize?: number;
}

export interface StockLevelRow {
  productId: string;
  sku: string;
  name: string;
  categoryName: string | null;
  unitCode: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  quantity: string;
  minStock: string;
  /** minStock > 0 and quantity <= minStock */
  low: boolean;
  /** null without inventory.cost.view */
  averageCost: string | null;
  /** quantity x averageCost, 2 decimals; null without inventory.cost.view */
  value: string | null;
}

export interface StockLevelPage {
  items: StockLevelRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Over every row matching the filters (not only this page) */
  totals: { quantity: string; value: string | null };
}

// ── Ledger ──────────────────────────────────────────────────────────────────

export interface StockMoveQuery {
  productId?: string;
  warehouseId?: string;
  type?: StockMoveTypeCode;
  /** YYYY-MM-DD, inclusive (UTC days) */
  from?: string;
  to?: string;
  /** Contains, case-insensitive */
  reference?: string;
  page?: number;
  pageSize?: number;
}

export interface StockMoveRow {
  id: string;
  createdAt: string;
  type: StockMoveTypeCode;
  productId: string;
  sku: string;
  productName: string;
  unitCode: string;
  warehouseId: string;
  warehouseCode: string;
  /** Signed: + in, - out */
  quantity: string;
  /** Balance of this product in this warehouse right after the move */
  balanceAfter: string;
  /** null without inventory.cost.view */
  unitCost: string | null;
  /** quantity x unitCost (signed, 2 decimals); null without inventory.cost.view */
  value: string | null;
  reference: string | null;
  reason: string | null;
  sourceType: string | null;
  sourceId: string | null;
  transferId: string | null;
  createdBy: string | null;
}

export interface StockMovePage {
  items: StockMoveRow[];
  total: number;
  page: number;
  pageSize: number;
}

// ── Adjustments ─────────────────────────────────────────────────────────────

/** counted: the line gives the quantity found by the count; difference: the signed change. */
export const STOCK_ADJUSTMENT_MODES = ['counted', 'difference'] as const;
export type StockAdjustmentMode = (typeof STOCK_ADJUSTMENT_MODES)[number];

export interface StockAdjustmentLineInput {
  productId: string;
  /** Decimal string, up to 4 decimals. counted: >= 0; difference: non-zero, signed */
  quantity: string;
  /** Overrides the document reason for this line */
  reason?: string;
}

export interface StockAdjustmentInput {
  warehouseId: string;
  mode: StockAdjustmentMode;
  /** Required, 3..200 characters */
  reason: string;
  /** 1..200 lines, each product at most once */
  lines: StockAdjustmentLineInput[];
}

export interface StockAdjustmentResultLine {
  productId: string;
  sku: string;
  name: string;
  before: string;
  after: string;
  difference: string;
  /** null without inventory.cost.view */
  unitCost: string | null;
}

export interface StockAdjustmentResult {
  reference: string;
  warehouseId: string;
  /** Lines with a non-zero difference (the others were skipped) */
  lines: StockAdjustmentResultLine[];
  skipped: number;
}

// ── Transfers ───────────────────────────────────────────────────────────────

export interface StockTransferInput {
  fromWarehouseId: string;
  toWarehouseId: string;
  note?: string;
  /** 1..200 lines, each product at most once; quantity > 0 */
  lines: Array<{ productId: string; quantity: string }>;
}

export interface StockTransferResult {
  reference: string;
  transferId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  lines: Array<{
    productId: string;
    sku: string;
    name: string;
    quantity: string;
    /** null without inventory.cost.view */
    unitCost: string | null;
  }>;
}

// ── Opening balances ────────────────────────────────────────────────────────

/** Columns of the template (normalised headers). warehouse = code, empty = default warehouse. */
export const STOCK_OPENING_COLUMNS = ['sku', 'warehouse', 'quantity', 'unit_cost'] as const;

export interface StockOpeningRow {
  line: number;
  sku: string;
  productName: string | null;
  warehouseCode: string | null;
  quantity: string | null;
  /** Cost that will be used (file value, else current average cost, else purchase price) */
  unitCost: string | null;
  status: 'valid' | 'error';
  errors: string[];
}

export interface StockOpeningReport {
  dryRun: boolean;
  totals: { valid: number; error: number };
  rows: StockOpeningRow[];
  /** Reference written on the moves (confirm only) */
  reference: string | null;
}
