/**
 * Sales (T8): customers, quotations and sales orders.
 * Money and quantities are sent as strings. Exported names are prefixed (Sales / Customer).
 *
 * Customers (prefix /api/v1/sales/customers)
 *  - GET    /?search=&status=active|inactive|all&page=&pageSize=   Paginated<CustomerListItem>  [sales.customer.read]
 *           search: code, name, email, phone, tax ID (contains, case-insensitive). Default status=active.
 *  - GET    /:id        CustomerDetail (balance, credit limit, open orders)                 [sales.customer.read]
 *  - POST   /           CustomerInput -> CustomerDetail. 409 duplicate code.                  [sales.customer.write]
 *  - PATCH  /:id        Partial<CustomerInput> (isActive=false deactivates) -> CustomerDetail [sales.customer.write]
 *
 * Quotations / orders (prefix /api/v1/sales/orders). A quotation is a SalesOrder with status QUOTATION.
 *  - GET    /?kind=quotation|order&status=&customerId=&search=&page=&pageSize=&sort=&order=
 *           Paginated<SalesOrderListItem>. kind=quotation: never confirmed (QUOTATION + cancelled quotations);
 *           kind=order: confirmed (CONFIRMED, PARTIALLY_DELIVERED, DELIVERED, cancelled orders).  [sales.order.read]
 *  - GET    /lookups                       SalesOrderLookups (active warehouses, default one)    [sales.order.read]
 *  - GET    /product-options?search=&warehouseId=   SalesProductOption[] (max 20 active products) [sales.order.read]
 *  - GET    /:id                           SalesOrderDetail                                     [sales.order.read]
 *  - POST   /                              SalesQuotationInput -> SalesOrderDetail (QUO number)  [sales.order.write]
 *  - PATCH  /:id                           Partial<SalesQuotationInput>; `lines` replaces all lines.
 *                                          Only while QUOTATION (409 otherwise).                 [sales.order.write]
 *  - POST   /:id/confirm                   SalesConfirmInput -> SalesOrderDetail (SO number)    [sales.order.confirm]
 *           409 SalesConfirmError: code INSUFFICIENT_STOCK (shortages) or CREDIT_LIMIT_EXCEEDED (credit).
 *           override=true passes the credit check only with sales.credit.override (403 otherwise).
 *  - POST   /:id/cancel                    quotation, or order without delivery / invoice        [sales.order.confirm]
 *  - GET    /:id/pdf?lang=en|fr            quotation / order PDF (inline). Arabic prints in English
 *                                          (the PDF font has no Arabic glyphs).                  [sales.order.read]
 *
 * Margins and costs (unitCost, lineCost, margin, marginPercent, costTotal, marginTotal) are present
 * only with inventory.cost.view. unitCost = product cost per base unit when the line was saved
 * (average cost, or purchase price while there is no average cost yet).
 * Errors: 400 validation ({ message: string | string[] }), 403 permission, 404 unknown id, 409 state / rules.
 */
// ── Customers ───────────────────────────────────────────────────────────────

export const CUSTOMER_STATUS_FILTERS = ['active', 'inactive', 'all'] as const;
export type CustomerStatusFilter = (typeof CUSTOMER_STATUS_FILTERS)[number];

export interface CustomerListItem {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  paymentTermDays: number;
  /** null = no limit */
  creditLimit: string | null;
  /** Open customer invoices (POSTED / PARTIALLY_PAID, amount still due) minus open credit notes */
  balance: string;
  isActive: boolean;
}

export interface CustomerDetail extends CustomerListItem {
  address: string | null;
  notes: string | null;
  /** creditLimit - balance; null when there is no limit (may be negative) */
  availableCredit: string | null;
  /** Confirmed orders not fully delivered (count and total) */
  openOrders: { count: number; total: string };
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInput {
  code: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  taxId?: string | null;
  paymentTermDays?: number;
  /** null or "" = no limit */
  creditLimit?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

// ── Quotations / sales orders ───────────────────────────────────────────────

export const SALES_ORDER_STATUSES = [
  'QUOTATION',
  'CONFIRMED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];

export const SALES_ORDER_KINDS = ['quotation', 'order'] as const;
export type SalesOrderKind = (typeof SALES_ORDER_KINDS)[number];

export const SALES_ORDER_SORT_FIELDS = ['number', 'orderDate', 'total', 'createdAt'] as const;
export type SalesOrderSortField = (typeof SALES_ORDER_SORT_FIELDS)[number];

export type SalesDiscountType = 'PERCENT' | 'AMOUNT';

export interface SalesPartyRef {
  id: string;
  code: string;
  name: string;
}

export interface SalesOrderListItem {
  id: string;
  /** QUO-… while a quotation, SO-… once confirmed */
  number: string;
  quotationNo: string | null;
  status: SalesOrderStatus;
  customer: SalesPartyRef;
  warehouse: SalesPartyRef;
  orderDate: string;
  validUntil: string | null;
  confirmedAt: string | null;
  total: string;
  lineCount: number;
  createdAt: string;
}

export interface SalesOrderLine {
  id: string;
  lineNo: number;
  product: { id: string; sku: string; name: string };
  unit: { id: string; code: string; name: string };
  /** Base units per unit of the line (1 for the base unit) */
  unitFactor: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  /** qty x price after the line discount */
  lineSubtotal: string;
  /** Share of the document discount */
  docDiscount: string;
  lineTax: string;
  /** Including tax */
  lineTotal: string;
  deliveredQty: string;
  /** Cost per base unit. inventory.cost.view only */
  unitCost?: string;
  /** unitCost x factor x qty. inventory.cost.view only */
  lineCost?: string;
  /** Net sale (after discounts, excl. tax) - lineCost. inventory.cost.view only */
  margin?: string;
  /** margin / net sale x 100, null when the net sale is 0. inventory.cost.view only */
  marginPercent?: string | null;
}

export interface SalesOrderDetail extends Omit<SalesOrderListItem, 'lineCount'> {
  customer: SalesPartyRef & {
    creditLimit: string | null;
    balance: string;
    email: string | null;
    phone: string | null;
    address: string | null;
  };
  discountType: SalesDiscountType | null;
  discountValue: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  notes: string | null;
  creditOverride: boolean;
  createdBy: { id: string; fullName: string };
  updatedAt: string;
  lines: SalesOrderLine[];
  /** Deliveries already made (T9); empty for a quotation */
  deliveries: { id: string; number: string; deliveredAt: string }[];
  /** Net sale excl. tax (subtotal - document discount). Always present */
  netTotal: string;
  /** inventory.cost.view only */
  costTotal?: string;
  marginTotal?: string;
  marginPercent?: string | null;
  /** What the current user can do now (state + permissions) */
  can: { edit: boolean; confirm: boolean; cancel: boolean; overrideCredit: boolean };
}

export interface SalesQuotationLineInput {
  productId: string;
  /** Base unit when omitted; otherwise the base unit or a ProductUnit marked for sale */
  unitId?: string;
  quantity: string;
  /** Default: product sale price x unit factor */
  unitPrice?: string;
  /** 0–100, default 0 */
  discountPct?: string;
}

export interface SalesQuotationInput {
  customerId: string;
  /** Default: the default warehouse */
  warehouseId?: string;
  /** YYYY-MM-DD, default today */
  orderDate?: string;
  validUntil?: string | null;
  discountType?: SalesDiscountType | null;
  discountValue?: string;
  notes?: string | null;
  lines: SalesQuotationLineInput[];
}

export interface SalesConfirmInput {
  /** Confirm above the credit limit; requires sales.credit.override */
  override?: boolean;
}

export interface SalesStockShortage {
  productId: string;
  sku: string;
  name: string;
  /** In base units */
  required: string;
  /** On hand in the order's warehouse minus what other open orders reserve */
  available: string;
  unitCode: string;
}

export interface SalesCreditCheck {
  creditLimit: string;
  balance: string;
  orderTotal: string;
  /** balance + orderTotal */
  projected: string;
  /** projected - creditLimit */
  excess: string;
}

/** Body of a 409 from POST /sales/orders/:id/confirm */
export type SalesConfirmError =
  | {
      statusCode: 409;
      code: 'INSUFFICIENT_STOCK';
      message: string;
      shortages: SalesStockShortage[];
    }
  | {
      statusCode: 409;
      code: 'CREDIT_LIMIT_EXCEEDED';
      message: string;
      credit: SalesCreditCheck;
      /** true when the user has sales.credit.override (resend with override: true) */
      canOverride: boolean;
    };

export interface SalesOrderLookups {
  warehouses: { id: string; code: string; name: string; isDefault: boolean }[];
  /** ISO 4217 */
  currency: string;
  allowNegativeStock: boolean;
}

export interface SalesProductOption {
  id: string;
  sku: string;
  name: string;
  salePrice: string;
  /** Tax % copied onto the line (product tax, else company default, else 0) */
  taxRate: string;
  baseUnit: { id: string; code: string; name: string };
  /** Base unit first (factor "1"), then pack units marked for sale */
  units: { id: string; code: string; name: string; factor: string; price: string }[];
  /** On hand in the requested warehouse (base unit); "0" when no warehouse given */
  onHand: string;
}
