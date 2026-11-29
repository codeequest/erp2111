/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 *
 * T6 — Suppliers and purchase orders (goods receipts are T7).
 * All routes under /api/v1, JSON. Errors: Nest's { statusCode, message } —
 * 400 validation (message: string | string[]), 403 missing permission, 404 unknown id,
 * 409 conflict (duplicate code, document not in the right status).
 *
 * Suppliers — read: purchasing.supplier.read, write: purchasing.supplier.write
 *   GET    purchasing/suppliers?search=&status=active|inactive|all&page=&pageSize=
 *            -> Paginated<SupplierListItem>  (search: code, name, email, phone, tax ID; default status=active)
 *   GET    purchasing/suppliers/:id               -> SupplierDetail (balanceDue, recent orders)
 *   POST   purchasing/suppliers                   SupplierInput -> SupplierDetail (201)
 *            code optional: empty = next "SUP-00001"; 409 when the code is taken.
 *   PATCH  purchasing/suppliers/:id               Partial<SupplierInput> -> SupplierDetail
 *   POST   purchasing/suppliers/:id/deactivate    -> SupplierDetail
 *   POST   purchasing/suppliers/:id/activate      -> SupplierDetail
 *
 * Purchase orders — read: purchasing.order.read, write: purchasing.order.write,
 *                   confirm / cancel: purchasing.order.confirm
 *   GET    purchasing/orders?status=&supplierId=&from=&to=&search=&page=&pageSize=
 *            -> Paginated<PoListItem>   (from / to: YYYY-MM-DD on orderDate, search: PO number)
 *   GET    purchasing/orders/lookups              -> PoLookups (active suppliers, active warehouses)  [order.write]
 *   GET    purchasing/orders/products?search=     -> PoProductOption[] (active products, max 20)      [order.write]
 *   GET    purchasing/orders/suggestions          -> PoSuggestions                                    [order.write]
 *   POST   purchasing/orders/suggestions          PoSuggestionCreateInput -> PoSuggestionCreateResult (201) [order.write]
 *            one draft PO per group; quantities and prices recomputed server-side.
 *   GET    purchasing/orders/:id                  -> PoDetail (lines, receipts)
 *   POST   purchasing/orders                      PoInput -> PoDetail (201, status DRAFT, number from the sequence)
 *   PATCH  purchasing/orders/:id                  Partial<PoInput> -> PoDetail  (409 unless DRAFT; lines replace all lines)
 *   POST   purchasing/orders/:id/confirm          -> PoDetail  DRAFT -> CONFIRMED (409 otherwise, 400 inactive supplier)
 *   POST   purchasing/orders/:id/cancel           -> PoDetail  DRAFT | CONFIRMED -> CANCELLED, 409 when anything was received
 *   GET    purchasing/orders/:id/pdf?download=1   application/pdf (inline unless download=1)
 *
 * Line rules: product must be active; unitId = the base unit (factor 1) or a ProductUnit marked
 * for purchase (its factor is copied); unitPrice default = purchasePrice x factor; taxRate copied
 * from the product's tax rate; totals always computed by the server (computeTotals).
 * Statuses: DRAFT -> CONFIRMED -> PARTIALLY_RECEIVED -> RECEIVED (receipts, T7); DRAFT | CONFIRMED -> CANCELLED.
 */
import type { Paginated, UnitRef } from './products';

export const PO_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const SUPPLIER_STATUS_FILTERS = ['active', 'inactive', 'all'] as const;
export type SupplierStatusFilter = (typeof SUPPLIER_STATUS_FILTERS)[number];

export interface SupplierRef {
  id: string;
  code: string;
  name: string;
}

// ── Suppliers ────────────────────────────────────────────────────────────────

export interface SupplierListItem extends SupplierRef {
  email: string | null;
  phone: string | null;
  taxId: string | null;
  paymentTermDays: number;
  isActive: boolean;
}

export interface SupplierDetail extends SupplierListItem {
  address: string | null;
  notes: string | null;
  /** Sum of (total - amountPaid) of the supplier bills POSTED or PARTIALLY_PAID; "0" when none */
  balanceDue: string;
  /** Number of bills counted in balanceDue */
  openBillCount: number;
  orderCount: number;
  /** Latest 10 purchase orders */
  recentOrders: PoListItem[];
  createdAt: string;
  updatedAt: string;
}

/** Body of POST purchasing/suppliers. PATCH accepts any subset. */
export interface SupplierInput {
  /** Empty or missing = generated (SUP-00001) */
  code?: string | null;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  taxId?: string | null;
  paymentTermDays?: number;
  notes?: string | null;
  isActive?: boolean;
}

// ── Purchase orders ──────────────────────────────────────────────────────────

export interface PoWarehouseRef {
  id: string;
  code: string;
  name: string;
}

export interface PoListItem {
  id: string;
  number: string;
  status: PoStatus;
  supplier: SupplierRef;
  warehouse: PoWarehouseRef;
  /** YYYY-MM-DD */
  orderDate: string;
  /** YYYY-MM-DD or null */
  expectedDate: string | null;
  lineCount: number;
  total: string;
  createdAt: string;
}

export interface PoLine {
  id: string;
  lineNo: number;
  product: { id: string; sku: string; name: string };
  unit: UnitRef;
  /** Base units per line unit */
  unitFactor: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  /** qty x price after the line discount */
  lineSubtotal: string;
  lineTax: string;
  /** lineSubtotal + lineTax */
  lineTotal: string;
  /** In line units */
  receivedQty: string;
}

export interface PoReceiptRef {
  id: string;
  number: string;
  receivedAt: string;
  warehouse: PoWarehouseRef;
}

export interface PoDetail extends PoListItem {
  notes: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  confirmedAt: string | null;
  createdBy: { id: string; fullName: string };
  updatedAt: string;
  lines: PoLine[];
  receipts: PoReceiptRef[];
  /** Actions allowed by the status (permissions are checked separately) */
  canEdit: boolean;
  canConfirm: boolean;
  canCancel: boolean;
}

export interface PoLineInput {
  productId: string;
  /** Default: the product's base unit */
  unitId?: string;
  /** > 0, up to 4 decimals */
  quantity: string;
  /** Default: purchasePrice x unit factor */
  unitPrice?: string;
  /** 0–100, default 0 */
  discountPct?: string;
}

/** Body of POST purchasing/orders. PATCH accepts any subset; `lines` replaces every line. */
export interface PoInput {
  supplierId: string;
  /** Default: the default warehouse */
  warehouseId?: string;
  /** YYYY-MM-DD, default today */
  orderDate?: string;
  expectedDate?: string | null;
  notes?: string | null;
  /** At least one line */
  lines: PoLineInput[];
}

export interface PoLookups {
  suppliers: SupplierRef[];
  warehouses: (PoWarehouseRef & { isDefault: boolean })[];
}

export interface PoProductUnitOption extends UnitRef {
  /** Base units per unit ("1" for the base unit) */
  factor: string;
  /** Default unit price in this unit = purchasePrice x factor */
  unitPrice: string;
  isBase: boolean;
}

export interface PoProductOption {
  id: string;
  sku: string;
  name: string;
  baseUnit: UnitRef;
  /** Tax % of the product ("0" without tax rate) */
  taxRate: string;
  /** Base unit first, then the purchase pack units */
  units: PoProductUnitOption[];
  stockOnHand: string;
  minStock: string;
}

// ── Suggested orders ─────────────────────────────────────────────────────────

/** Why the product is in this group */
export type PoSuggestionSource = 'preferred' | 'last_order' | 'none';

export interface PoSuggestionLine {
  product: { id: string; sku: string; name: string };
  unit: UnitRef;
  /** Total stock in every warehouse (base unit) */
  stockOnHand: string;
  /** Still to receive on open orders (DRAFT, CONFIRMED, PARTIALLY_RECEIVED), base unit */
  onOrder: string;
  minStock: string;
  /** ceil(minStock - stockOnHand - onOrder), base unit, > 0 */
  suggestedQty: string;
  /** purchasePrice (base unit) */
  unitPrice: string;
  taxRate: string;
  /** suggestedQty x unitPrice, before tax */
  lineSubtotal: string;
  source: PoSuggestionSource;
}

export interface PoSuggestionGroup {
  /** null = no preferred supplier and never ordered */
  supplier: SupplierRef | null;
  lines: PoSuggestionLine[];
  /** Sum of line subtotals, before tax */
  estimatedSubtotal: string;
}

export interface PoSuggestions {
  /** Groups with a supplier first (by name), the "no supplier" group last */
  groups: PoSuggestionGroup[];
  generatedAt: string;
}

export interface PoSuggestionCreateInput {
  /** One draft PO per entry */
  groups: {
    /** Supplier of the new PO (required, also for the "no supplier" group) */
    supplierId: string;
    /** Products to order; default = every suggested product of that supplier's group */
    productIds?: string[];
  }[];
  /** Default: the default warehouse */
  warehouseId?: string;
}

export interface PoSuggestionCreateResult {
  orders: PoListItem[];
}
