/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 */

// ═════════════════════════════════════════════════════════════════════════════
// T10 — Customer invoices and credit notes (prefix /api/v1/invoicing/invoices)
// ═════════════════════════════════════════════════════════════════════════════
/**
 *  - GET  /?type=invoice|credit_note&status=&customerId=&salesOrderId=&dateFrom=&dateTo=&search=&page=&pageSize=&sort=&order=
 *         Paginated<InvoiceListItem>. search: number, customer name / code, order number.     [invoicing.invoice.read]
 *  - GET  /lookups                         InvoiceLookups (currency, active tax rates)          [invoicing.invoice.read]
 *  - GET  /customer-options?search=        InvoiceCustomerOption[] (max 20 active customers)    [invoicing.invoice.read]
 *  - GET  /product-options?search=         InvoiceProductOption[] (max 20 active products)      [invoicing.invoice.read]
 *  - GET  /invoiceable-orders?search=&customerId=   InvoiceableOrderOption[] (max 20 confirmed,
 *         not cancelled orders, those with something to invoice first)                          [invoicing.invoice.read]
 *  - GET  /invoiceable/:salesOrderId       InvoiceableOrder (per line: delivered, invoiced, invoiceable) [invoicing.invoice.read]
 *  - GET  /:id                             InvoiceDetail                                         [invoicing.invoice.read]
 *  - POST /                                InvoiceInput -> InvoiceDetail (DRAFT, number DRAFT-…) [invoicing.invoice.write]
 *         With salesOrderId and no `lines`: every invoiceable quantity of the order.
 *         409 { code: 'NOTHING_TO_INVOICE' } when nothing delivered is left to invoice.
 *  - PATCH /:id                            Partial<InvoiceInput>; `lines` replaces all lines. DRAFT only (409).
 *         Credit notes: only issueDate, dueDate, notes (to change lines, cancel the draft and create another).
 *                                                                                               [invoicing.invoice.write]
 *  - POST /:id/post                        validate: final number (INV-… / CN-…) without gap, POSTED, read-only [invoicing.invoice.post]
 *  - POST /:id/cancel                      DRAFT, or POSTED without payment nor active credit note [invoicing.invoice.post]
 *  - POST /:id/credit-note                 InvoiceCreditNoteInput -> InvoiceDetail of the new DRAFT credit note
 *         (posted invoice only; total <= invoice total - other active credit notes, 409 otherwise) [invoicing.invoice.post]
 *  - GET  /:id/pdf?lang=en|fr|ar           PDF inline (Arabic prints in English: no Arabic glyphs in the PDF font) [invoicing.invoice.read]
 *
 * Invoiceable quantity of a sales order line (in the line's unit):
 *   deliveredQty − Σ quantity of CUSTOMER_INVOICE lines linked by salesOrderLineId (not CANCELLED, drafts included)
 *               + Σ quantity of CUSTOMER_CREDIT_NOTE lines linked by salesOrderLineId on credit notes made for a
 *                 customer return (customerReturnId set, not CANCELLED),
 *   floored at 0. Assumption for T9: a return lowers SalesOrderLine.deliveredQty by the returned quantity.
 *   Commercial credit notes (without return) do not make quantities invoiceable again.
 * Statuses: DRAFT → POSTED → PARTIALLY_PAID → PAID (payments: T11, via amountPaid), CANCELLED.
 * Errors: 400 validation ({ message: string | string[] }), 403 permission, 404 unknown id, 409 state / rules
 * (409 bodies may carry `code`: NOTHING_TO_INVOICE, QUANTITY_EXCEEDS_INVOICEABLE, CREDIT_EXCEEDS_REMAINING,
 * NOT_DRAFT, HAS_PAYMENTS, HAS_CREDIT_NOTES).
 */

export const INVOICE_STATUSES = ['DRAFT', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const CUSTOMER_INVOICE_TYPES = ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] as const;
export type CustomerInvoiceType = (typeof CUSTOMER_INVOICE_TYPES)[number];

/** Filter value of GET /invoicing/invoices?type= */
export const INVOICE_TYPE_FILTERS = ['invoice', 'credit_note'] as const;
export type InvoiceTypeFilter = (typeof INVOICE_TYPE_FILTERS)[number];

export const INVOICE_SORT_FIELDS = ['number', 'issueDate', 'dueDate', 'total', 'createdAt'] as const;
export type InvoiceSortField = (typeof INVOICE_SORT_FIELDS)[number];

export type InvoiceDiscountType = 'PERCENT' | 'AMOUNT';

export type InvoiceErrorCode =
  | 'NOTHING_TO_INVOICE'
  | 'QUANTITY_EXCEEDS_INVOICEABLE'
  | 'CREDIT_EXCEEDS_REMAINING'
  | 'NOT_DRAFT'
  | 'HAS_PAYMENTS'
  | 'HAS_CREDIT_NOTES';

/** Body of a 409 carrying a code */
export interface InvoiceConflictError {
  statusCode: 409;
  code: InvoiceErrorCode;
  message: string;
}

export interface InvoicePartyRef {
  id: string;
  code: string;
  name: string;
}

export interface InvoiceDocRef {
  id: string;
  number: string;
}

export interface InvoiceListItem {
  id: string;
  /** Final number once posted (INV-… / CN-…), DRAFT-… before */
  number: string;
  type: CustomerInvoiceType;
  status: InvoiceStatus;
  customer: InvoicePartyRef;
  salesOrder: InvoiceDocRef | null;
  /** Credit notes: the corrected invoice */
  originalInvoice: InvoiceDocRef | null;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  total: string;
  amountPaid: string;
  /** total − amountPaid */
  amountDue: string;
  /** Unpaid posted invoice whose due date is past */
  overdue: boolean;
  postedAt: string | null;
  createdAt: string;
}

export interface InvoiceLine {
  id: string;
  lineNo: number;
  /** null for a free-text line */
  product: { id: string; sku: string; name: string } | null;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRateId: string | null;
  taxRate: string;
  /** qty × price after the line discount */
  lineSubtotal: string;
  lineTax: string;
  /** After the document discount, including tax */
  lineTotal: string;
  /** Base units per invoiced unit */
  unitFactor: string;
  /** Unit code of the order line (null for manual lines) */
  unitCode: string | null;
  salesOrderLineId: string | null;
  /** Draft lines linked to an order: max quantity this line may take (invoiceable excluding this invoice) */
  maxQuantity: string | null;
}

export interface InvoicePaymentRef {
  paymentId: string;
  number: string;
  paidAt: string;
  method: string;
  amount: string;
}

export interface InvoiceDetail extends Omit<InvoiceListItem, 'customer'> {
  customer: InvoicePartyRef & {
    email: string | null;
    phone: string | null;
    address: string | null;
    taxId: string | null;
    paymentTermDays: number;
  };
  customerReturn: InvoiceDocRef | null;
  discountType: InvoiceDiscountType | null;
  discountValue: string;
  /** Sum of line subtotals (after line discounts) */
  subtotal: string;
  /** Line discounts + document discount */
  discountTotal: string;
  taxTotal: string;
  /** total − taxTotal */
  netTotal: string;
  notes: string | null;
  createdBy: { id: string; fullName: string };
  updatedAt: string;
  lines: InvoiceLine[];
  /** Payments allocated to this document (T11) */
  payments: InvoicePaymentRef[];
  /** Invoices: credit notes correcting it */
  creditNotes: (InvoiceDocRef & { status: InvoiceStatus; total: string; issueDate: string })[];
  /** Invoices: total of the active (not cancelled) credit notes */
  creditedTotal: string;
  /** Invoices: amount still creditable = total − creditedTotal */
  creditableRemaining: string;
  /** What the current user can do now (state + permissions) */
  can: { edit: boolean; post: boolean; cancel: boolean; creditNote: boolean };
}

export interface InvoiceLineInput {
  /** Line taken from the invoice's sales order: product, unit, price, discount and tax come from the order line */
  salesOrderLineId?: string;
  /** Manual line: a product (default price = sale price, tax = product tax) … */
  productId?: string | null;
  /** … or free text (required without product) */
  description?: string;
  quantity: string;
  unitPrice?: string;
  /** 0–100, default 0 */
  discountPct?: string;
  /** Default: product tax rate, else company default, else 0 */
  taxRateId?: string | null;
}

export interface InvoiceInput {
  /** Required without salesOrderId (taken from the order otherwise) */
  customerId?: string;
  /** Invoice from a confirmed sales order (cannot be changed afterwards) */
  salesOrderId?: string;
  /** YYYY-MM-DD, default today */
  issueDate?: string;
  /** YYYY-MM-DD, default issueDate + customer payment term */
  dueDate?: string | null;
  discountType?: InvoiceDiscountType | null;
  discountValue?: string;
  notes?: string | null;
  /** Lines; with salesOrderId and no lines: all invoiceable quantities */
  lines?: InvoiceLineInput[];
}

export interface InvoiceCreditNoteInput {
  /** Omitted: credit every line of the invoice in full (409 if part is already credited) */
  lines?: { invoiceLineId: string; quantity: string }[];
  issueDate?: string;
  notes?: string | null;
}

export interface InvoiceLookups {
  /** ISO 4217 */
  currency: string;
  taxRates: { id: string; name: string; rate: string }[];
  defaultTaxRateId: string | null;
}

export interface InvoiceCustomerOption extends InvoicePartyRef {
  paymentTermDays: number;
}

export interface InvoiceProductOption {
  id: string;
  sku: string;
  name: string;
  /** Per base unit */
  salePrice: string;
  baseUnitCode: string;
  taxRateId: string | null;
  taxRate: string;
}

export interface InvoiceableOrderOption {
  id: string;
  number: string;
  status: string;
  customer: InvoicePartyRef;
  orderDate: string;
  total: string;
  /** Number of lines with an invoiceable quantity > 0 */
  invoiceableLines: number;
}

export interface InvoiceableOrderLine {
  salesOrderLineId: string;
  lineNo: number;
  product: { id: string; sku: string; name: string };
  unitCode: string;
  ordered: string;
  delivered: string;
  invoiced: string;
  invoiceable: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
}

export interface InvoiceableOrder {
  id: string;
  number: string;
  status: string;
  customer: InvoiceCustomerOption;
  orderDate: string;
  /** Order document discount; the invoice takes it as a percentage of `subtotal` (an amount is converted) */
  discountType: InvoiceDiscountType | null;
  discountValue: string;
  /** Order subtotal after line discounts */
  subtotal: string;
  lines: InvoiceableOrderLine[];
}
