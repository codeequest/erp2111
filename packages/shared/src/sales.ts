/** Sales: customers, quotations and sales orders. Money is sent as decimal strings. */
import type { Paginated } from './products';

// ── Customers ────────────────────────────────────────────────────────────────

export interface CustomerRow {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  paymentTermDays: number;
  /** null = no limit */
  creditLimit: string | null;
  isActive: boolean;
  /** Open invoices minus credit notes and unallocated payments */
  balance: string;
  /** Confirmed orders not invoiced yet */
  openOrders: string;
  /** creditLimit − balance − openOrders; null when there is no limit */
  availableCredit: string | null;
}

export interface CustomerDetail extends CustomerRow {
  currency: string;
  address: string | null;
  notes: string | null;
  createdAt: string;
  recentOrders: SalesOrderListItem[];
}

export interface CustomerInput {
  /** Left blank → generated (C00001, C00002…) */
  code?: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  taxId?: string | null;
  paymentTermDays?: number;
  creditLimit?: string | null;
  notes?: string | null;
  isActive?: boolean;
}

export type CustomerStatusFilter = 'active' | 'inactive' | 'all';

/** A page of customers; amounts are in the company currency. */
export interface CustomerPage extends Paginated<CustomerRow> {
  currency: string;
}

// ── Quotations and orders ───────────────────────────────────────────────────

export const SALES_ORDER_STATUSES = [
  'QUOTATION',
  'CONFIRMED',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type SalesOrderStatusCode = (typeof SALES_ORDER_STATUSES)[number];

export const SALES_ORDER_STATUS_LABELS: Record<SalesOrderStatusCode, string> = {
  QUOTATION: 'Quotation',
  CONFIRMED: 'Confirmed',
  PARTIALLY_DELIVERED: 'Partially delivered',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export interface SalesLineInput {
  productId: string;
  /** The product's base unit or one of its sale pack units */
  unitId: string;
  quantity: string;
  /** Price of one `unitId`, excluding tax */
  unitPrice: string;
  /** 0–100 */
  discountPct?: string;
  /** Tax % (0–100); defaults to the product's rate, then the company default */
  taxRate?: string;
}

export interface SalesOrderInput {
  customerId: string;
  warehouseId: string;
  /** yyyy-mm-dd */
  orderDate?: string;
  validUntil?: string | null;
  notes?: string | null;
  lines: SalesLineInput[];
}

export interface SalesOrderLineDto {
  id: string;
  lineNo: number;
  product: { id: string; sku: string; name: string };
  unit: { id: string; code: string };
  unitFactor: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  /** quantity × unitPrice */
  gross: string;
  discount: string;
  /** After discount, excluding tax */
  net: string;
  tax: string;
  /** net + tax */
  total: string;
  deliveredQty: string;
  /** Only with inventory.cost.view: current average cost × quantity */
  cost?: string;
  margin?: string;
  /** margin / net × 100, null when net is 0 */
  marginPct?: string | null;
}

export interface SalesOrderListItem {
  id: string;
  number: string;
  quotationNo: string | null;
  status: SalesOrderStatusCode;
  customer: { id: string; code: string; name: string };
  warehouse: { id: string; code: string };
  orderDate: string;
  validUntil: string | null;
  total: string;
  lineCount: number;
  createdBy: { id: string; fullName: string };
  createdAt: string;
}

export interface SalesOrderDetail extends Omit<SalesOrderListItem, 'lineCount'> {
  customer: {
    id: string;
    code: string;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    taxId: string | null;
  };
  warehouse: { id: string; code: string; name: string };
  notes: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  confirmedAt: string | null;
  creditOverride: boolean;
  currency: string;
  lines: SalesOrderLineDto[];
  /** Only with inventory.cost.view */
  costTotal?: string;
  marginTotal?: string;
  marginPct?: string | null;
  /** What the current user may do now */
  can: { edit: boolean; confirm: boolean; cancel: boolean };
}

/** A page of orders; amounts are in the company currency. */
export interface SalesOrderPage extends Paginated<SalesOrderListItem> {
  currency: string;
}

/** Result of the checks run before confirming a quotation. */
export interface ConfirmCheck {
  stock: {
    ok: boolean;
    /** true when the company allows negative stock: shortages are warnings */
    allowNegative: boolean;
    lines: {
      productId: string;
      sku: string;
      name: string;
      unit: string;
      /** Base units */
      required: string;
      onHand: string;
      /** Reserved by other confirmed orders not delivered yet */
      reserved: string;
      available: string;
      shortage: string;
    }[];
  };
  credit: {
    ok: boolean;
    limit: string | null;
    balance: string;
    openOrders: string;
    thisOrder: string;
    /** balance + openOrders + thisOrder */
    exposure: string;
    /** exposure − limit, when above the limit */
    excess: string | null;
    /** Whether the current user may confirm anyway */
    canOverride: boolean;
  };
}

export interface ConfirmInput {
  /** Confirm above the credit limit (needs sales.credit.override) */
  overrideCredit?: boolean;
}

export interface CancelInput {
  reason: string;
}

/** A product as offered in the order line picker. */
export interface SalesProductOption {
  id: string;
  sku: string;
  name: string;
  barcode: string | null;
  /** Tax % that a new line gets */
  taxRate: string;
  units: { unitId: string; code: string; factor: string; price: string; isBase: boolean }[];
  /** Base units in the chosen warehouse */
  onHand: string;
  available: string;
  /** Only with inventory.cost.view: average cost of one base unit */
  averageCost?: string;
}

/** Everything the quotation form needs, readable with sales permissions only. */
export interface SalesFormOptions {
  currency: string;
  warehouses: { id: string; code: string; name: string }[];
  taxRates: { id: string; name: string; rate: string; isDefault: boolean }[];
}
