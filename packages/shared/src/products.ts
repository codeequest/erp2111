/**
 * Product types shared by the API and the web app.
 * Money and quantities are sent as strings to keep full decimal precision.
 *
 * Endpoints (prefix /api/v1/inventory/products) added or changed by T3 (Excel, purchase price, margins):
 *  - GET   /                     list. Items carry purchasePrice / cost / profit / marginPercent only
 *                                with inventory.cost.view (like averageCost).                [product.read]
 *  - GET   /:id                  detail, same cost rule, plus preferredSupplier.              [product.read]
 *  - POST  /, PATCH /:id         body ProductWriteInput = ProductInput + purchasePrice (needs inventory.cost.view,
 *                                403 otherwise) and preferredSupplierId (must exist, else 400). [product.write]
 *  - GET   /export?format=xlsx   same query as GET / (search, categoryId, lowStock, status, sort, order;
 *                                page / pageSize ignored). format=csv (default) keeps the CSV.
 *                                Cost columns only with inventory.cost.view.                  [product.read]
 *  - GET   /import/template      .xlsx template: "Products" sheet (PRODUCT_XLSX_HEADERS + one example
 *                                row) and "Lists" sheet (existing categories, units, tax rates). [product.write]
 *  - POST  /import?dryRun=true   multipart field "file": .csv OR .xlsx (detected from the content,
 *                                max 10 MB, 5000 rows). dryRun=true (default) = preview -> ImportReport.
 *                                dryRun=false = confirm: valid rows written in ONE transaction with an
 *                                AuditLog row per product; invalid rows skipped. Send the same file again
 *                                to confirm. A purchase_price column needs inventory.cost.view (403). [product.write]
 *  - POST  /bulk-price           BulkPriceRequest -> BulkPriceResult: category (optionally with its
 *                                sub-categories) or selection, sale and/or purchase price ± %, rounding,
 *                                dryRun preview, AuditLog per product. Target purchase / both needs
 *                                inventory.cost.view (403).                                   [product.write]
 *  Unchanged: POST /bulk (selection actions, adjustPrice = sale price), lookups, history (cost fields
 *  hidden without inventory.cost.view), images, units, labels, prices, activate / deactivate.
 *  Errors: 400 validation ({ message: string | string[] }), 403 missing permission, 404 unknown id,
 *  409 duplicate SKU / barcode.
 */

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Ref {
  id: string;
  name: string;
}

export interface UnitRef {
  id: string;
  code: string;
  name: string;
}

export interface TaxRateRef {
  id: string;
  name: string;
  /** Percentage, e.g. "19.00" */
  rate: string;
}

export const PRODUCT_SORT_FIELDS = ['name', 'sku', 'salePrice', 'createdAt'] as const;
export type ProductSortField = (typeof PRODUCT_SORT_FIELDS)[number];

export const PRODUCT_STATUS_FILTERS = ['active', 'inactive', 'all'] as const;
export type ProductStatusFilter = (typeof PRODUCT_STATUS_FILTERS)[number];

export interface ProductListItem {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: Ref | null;
  baseUnit: UnitRef;
  salePrice: string;
  /** Present only for users with inventory.cost.view */
  averageCost?: string;
  /** Reference purchase price (base unit). Present only with inventory.cost.view */
  purchasePrice?: string;
  /**
   * Cost used for margins: averageCost when it is > 0, otherwise purchasePrice.
   * Present only with inventory.cost.view
   */
  cost?: string;
  /** salePrice - cost. Present only with inventory.cost.view */
  profit?: string;
  /**
   * Margin on the sale price: (salePrice - cost) / salePrice x 100, 2 decimals, e.g. "25.00".
   * null when the sale price is 0. Present only with inventory.cost.view
   */
  marginPercent?: string | null;
  minStock: string;
  /** Sum of stock in every warehouse, in the base unit */
  stockOnHand: string;
  /** Relative URL of the product photo, or null */
  imageUrl: string | null;
  isActive: boolean;
}

export interface ProductStockLine {
  warehouse: { id: string; code: string; name: string };
  quantity: string;
}

export interface ProductStockMove {
  id: string;
  type: string;
  quantity: string;
  /** Present only for users with inventory.cost.view */
  unitCost?: string;
  reference: string | null;
  reason: string | null;
  warehouse: { id: string; code: string };
  createdAt: string;
}

export interface ProductDetail extends ProductListItem {
  description: string | null;
  /** Supplier used to group suggested purchase orders */
  preferredSupplier: { id: string; code: string; name: string } | null;
  taxRate: TaxRateRef | null;
  stockByWarehouse: ProductStockLine[];
  /** Other units the product is bought or sold in */
  packUnits: ProductPackUnit[];
  /** Present only for users with inventory.stock.read */
  recentMoves?: ProductStockMove[];
  createdAt: string;
  updatedAt: string;
}

/** Choices for the product form and filters. */
export interface ProductLookups {
  /** Active categories in tree order (parents before their children) */
  categories: CategoryNode[];
  units: UnitRef[];
  taxRates: TaxRateRef[];
}

/** Body of POST /inventory/products. PATCH accepts any subset. */
export interface ProductInput {
  sku: string;
  barcode?: string | null;
  name: string;
  description?: string | null;
  categoryId?: string | null;
  baseUnitId: string;
  taxRateId?: string | null;
  salePrice: string;
  minStock?: string;
}

/**
 * Full body accepted by POST /inventory/products and PATCH /:id (T3). Kept apart from
 * ProductInput so forms typed on ProductInput keep compiling; switch to this type to send them.
 */
export interface ProductWriteInput extends ProductInput {
  /** Requires inventory.cost.view (403 otherwise). Default "0" */
  purchasePrice?: string;
  /** Must be an existing supplier; null removes it */
  preferredSupplierId?: string | null;
}

// ── Phase 2: catalogue setup ────────────────────────────────────────────────

export interface CategoryNode {
  id: string;
  name: string;
  parentId: string | null;
  /** Full path, e.g. "Food › Oils" */
  path: string;
  /** 0 for top-level categories */
  depth: number;
  isActive: boolean;
  /** Products directly in this category (not in sub-categories) */
  productCount: number;
}

export interface CategoryInput {
  name: string;
  parentId?: string | null;
  isActive?: boolean;
}

export interface UnitRow extends UnitRef {
  productCount: number;
}

export interface UnitInput {
  code: string;
  name: string;
}

export interface TaxRateRow extends TaxRateRef {
  isActive: boolean;
}

export interface TaxRateInput {
  name: string;
  rate: string;
  isActive?: boolean;
}

/** A pack size of a product, e.g. 1 CTN = 24 PCS. */
export interface ProductPackUnit {
  unit: UnitRef;
  /** How many base units are in one of this unit */
  factor: string;
  forPurchase: boolean;
  forSale: boolean;
  barcode: string | null;
}

export interface ProductPackUnitInput {
  unitId: string;
  factor: string;
  forPurchase: boolean;
  forSale: boolean;
  barcode?: string | null;
}

/** Result of GET /inventory/products/barcode/:code */
export interface BarcodeMatch {
  product: ProductListItem;
  /** Set when the barcode belongs to a pack size rather than the base unit */
  packUnit: ProductPackUnit | null;
}

export interface LowStockSummary {
  count: number;
  /** The most urgent items (largest shortfall first) */
  items: Array<{
    id: string;
    sku: string;
    name: string;
    unitCode: string;
    stockOnHand: string;
    minStock: string;
  }>;
}

// ── Phase 3: import / export, history, bulk actions ─────────────────────────

/** Columns of the product CSV, in order. average_cost is export-only. */
export const PRODUCT_CSV_COLUMNS = [
  'sku',
  'barcode',
  'name',
  'description',
  'category',
  'base_unit',
  'tax_rate',
  'sale_price',
  'min_stock',
  'active',
] as const;

/** Import column that needs inventory.cost.view. */
export const PRODUCT_COST_IMPORT_COLUMNS = ['purchase_price'] as const;

/** Columns added at the end of the export (and purchase_price of the template) with inventory.cost.view. */
export const PRODUCT_COST_EXPORT_COLUMNS = [
  'purchase_price',
  'average_cost',
  'cost',
  'profit',
  'margin_percent',
] as const;

/**
 * Header text of each column in the .xlsx template and export. On import, headers are matched
 * after normalisation (case, accents, spaces and punctuation ignored), so "Sale price",
 * "sale_price" and "SALE PRICE" are the same column.
 */
export const PRODUCT_XLSX_HEADERS: Record<
  (typeof PRODUCT_CSV_COLUMNS)[number] | (typeof PRODUCT_COST_EXPORT_COLUMNS)[number],
  string
> = {
  sku: 'SKU',
  barcode: 'Barcode',
  name: 'Name',
  description: 'Description',
  category: 'Category',
  base_unit: 'Base unit',
  tax_rate: 'Tax rate',
  sale_price: 'Sale price',
  min_stock: 'Min stock',
  active: 'Active',
  purchase_price: 'Purchase price',
  average_cost: 'Average cost',
  cost: 'Cost',
  profit: 'Profit',
  margin_percent: 'Margin percent',
};

export type ProductExportFormat = 'csv' | 'xlsx';

export type ImportRowAction = 'create' | 'update' | 'unchanged' | 'error';

export interface ImportRowResult {
  /** Line number in the file (the header is line 1) */
  line: number;
  sku: string;
  /** Name in the file, or the current name of the product when the file has none */
  name: string | null;
  action: ImportRowAction;
  /** Why the row was rejected (action = error) */
  errors: string[];
  /** Fields that will change (action = update) */
  changes: string[];
}

export interface ImportReport {
  /** true when nothing was written (preview) */
  dryRun: boolean;
  /** Detected file type */
  format: 'csv' | 'xlsx';
  totals: Record<ImportRowAction, number>;
  rows: ImportRowResult[];
}

export interface HistoryEntry {
  id: string;
  action: string;
  user: string | null;
  createdAt: string;
  /** One line per changed field */
  changes: Array<{ field: string; from: string | null; to: string | null }>;
}

export const BULK_PRODUCT_ACTIONS = [
  'setCategory',
  'adjustPrice',
  'activate',
  'deactivate',
] as const;
export type BulkProductAction = (typeof BULK_PRODUCT_ACTIONS)[number];

export interface BulkProductRequest {
  ids: string[];
  action: BulkProductAction;
  /** setCategory: null removes the category */
  categoryId?: string | null;
  /** adjustPrice: e.g. "5" for +5 %, "-10" for -10 % */
  percent?: string;
}

export interface BulkProductResult {
  /** Products actually changed */
  updated: number;
  /** Selected products already in the requested state */
  skipped: number;
}

// ── Bulk price change by category or selection (T3) ─────────────────────────

export const BULK_PRICE_TARGETS = ['sale', 'purchase', 'both'] as const;
export type BulkPriceTarget = (typeof BULK_PRICE_TARGETS)[number];

/** Rounding step of the new prices (nearest multiple, half up). */
export const BULK_PRICE_ROUNDING = ['0.01', '0.05', '0.1', '0.5', '1'] as const;
export type BulkPriceRounding = (typeof BULK_PRICE_ROUNDING)[number];

/** Body of POST /inventory/products/bulk-price. */
export interface BulkPriceRequest {
  /** category: the products of categoryId; selection: the given ids */
  scope: 'category' | 'selection';
  /** scope = category */
  categoryId?: string;
  /** scope = category: include the products of its sub-categories (default false) */
  includeSubcategories?: boolean;
  /** scope = category: also change inactive products (default false) */
  includeInactive?: boolean;
  /** scope = selection: 1 to 500 ids */
  ids?: string[];
  /** e.g. "5" for +5 %, "-10" for -10 % (from -90 to 1000) */
  percent: string;
  /** Which price to change (default "sale"). purchase / both need inventory.cost.view */
  target?: BulkPriceTarget;
  /** Default "0.01" */
  rounding?: BulkPriceRounding;
  /** true = count and preview only, nothing is written (default false) */
  dryRun?: boolean;
}

export interface BulkPriceChange {
  id: string;
  sku: string;
  name: string;
  /** Only when the sale price is a target */
  salePrice?: { from: string; to: string };
  /** Only when the purchase price is a target */
  purchasePrice?: { from: string; to: string };
}

export interface BulkPriceResult {
  dryRun: boolean;
  /** Products in the scope */
  matched: number;
  /** Products whose price changes (or would change, in a preview) */
  updated: number;
  /** Products whose rounded price stays the same */
  unchanged: number;
  /** The first 50 products that change */
  sample: BulkPriceChange[];
}

// ── Price lists and labels ──────────────────────────────────────────────────

export interface PriceListRow {
  id: string;
  name: string;
  description: string | null;
  /** Applied to the sale price when a product has no fixed price, e.g. "-10.00" */
  adjustPercent: string;
  isActive: boolean;
  /** Number of fixed prices in the list */
  itemCount: number;
}

export interface PriceListInput {
  name: string;
  description?: string | null;
  adjustPercent: string;
  isActive?: boolean;
}

/** One selling unit of a product inside a price list. */
export interface PriceLine {
  unit: UnitRef;
  /** Base units in this unit ("1" for the base unit) */
  factor: string;
  /** Normal price for this unit: sale price x factor */
  standardPrice: string;
  /** The price this list charges (fixed, or computed from the list's percentage) */
  price: string;
  /** true when the list has its own price for this unit */
  fixed: boolean;
}

export interface PriceListProductRow {
  product: { id: string; sku: string; name: string; imageUrl: string | null };
  lines: PriceLine[];
}

/** PUT /inventory/price-lists/:id/products/:productId. A null price removes the fixed price. */
export interface SetProductPricesInput {
  prices: Array<{ unitId: string; price: string | null }>;
}

/** Prices of one product in every active price list (product page). */
export interface ProductListPrices {
  priceList: { id: string; name: string; adjustPercent: string };
  lines: PriceLine[];
}

export interface ProductLabel {
  id: string;
  sku: string;
  name: string;
  /** The product barcode, or null (the label then encodes the SKU) */
  barcode: string | null;
  unitCode: string;
  /** Sale price, or the chosen price list's price */
  price: string;
}
