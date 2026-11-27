/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes.
 */

// ═════════════════════════════════════════════════════════════════════════════
// T11 — Payments, statements, aging (prefix /api/v1/invoicing/payments)
// ═════════════════════════════════════════════════════════════════════════════
/**
 *  - GET  /?direction=IN|OUT&method=&partnerId=&dateFrom=&dateTo=&search=&page=&pageSize=&sort=&order=
 *         Paginated<PaymentListItem>. search: number, reference, partner name / code.    [invoicing.payment.read]
 *  - GET  /export?(same filters)            .xlsx of the filtered list (max 10 000 rows)    [invoicing.payment.read]
 *  - GET  /lookups                          PaymentLookups (currency)                       [invoicing.payment.read]
 *  - GET  /partner-options?partnerType=customer|supplier&search=
 *         PaymentPartnerOption[] (max 20 active partners, with their open balance)          [invoicing.payment.read]
 *  - GET  /open-documents?partnerType=&partnerId=
 *         PaymentOpenDocument[]: posted / partially paid invoices (customer) or bills (supplier)
 *         with something left to pay, oldest due date first.                                 [invoicing.payment.read]
 *  - GET  /statement?partnerType=&partnerId=&dateFrom=&dateTo=   PaymentStatement            [invoicing.payment.read]
 *  - GET  /statement/pdf?(same)&lang=en|fr|ar   PDF inline (Arabic prints in English)        [invoicing.payment.read]
 *  - GET  /statement/export?(same)&lang=     .xlsx                                           [invoicing.payment.read]
 *  - GET  /aging?partnerType=&asOf=YYYY-MM-DD (default today)   PaymentAgingReport           [invoicing.payment.read]
 *  - GET  /aging/export?(same)&lang=         .xlsx                                           [invoicing.payment.read]
 *  - GET  /:id                               PaymentDetail                                   [invoicing.payment.read]
 *  - POST /                                  PaymentInput -> PaymentDetail (201)             [invoicing.payment.record]
 *
 * Rules
 *  - direction IN = received from a customer (number RCPT-…), OUT = paid to a supplier (PAY-…).
 *  - Allocations: posted / partially paid documents of the same partner (IN: CUSTOMER_INVOICE,
 *    OUT: SUPPLIER_BILL), each amount > 0 and <= the document's amount due, one line per document,
 *    Σ allocations <= payment amount. The rest is an unallocated advance (shown, counted in balances).
 *  - Amount due of a document = total − amountPaid − Σ posted credit notes linked to it (floored at 0).
 *    After allocation the document becomes PAID when nothing is due, PARTIALLY_PAID otherwise.
 *  - Recording is atomic (one transaction, number without gap) and audit-logged. Payments are not
 *    deleted nor edited (no cancellation in this version).
 *  - Statement: opening balance at dateFrom (all movements before), then every posted invoice / bill
 *    (debit), credit note and payment (credit) in the period, with a running balance.
 *    Balance > 0 = the partner owes us (customer) / we owe the supplier (supplier).
 *  - Aging at `asOf`: every open document (amount due > 0, issued on or before asOf) by days past its
 *    due date (issue date when none): 0–30 (including not yet due), 31–60, 61–90, 90+. Unallocated
 *    payments and credit notes not linked to an invoice go to `unapplied` (negative) and reduce the total.
 * Errors: 400 validation ({ message }), 403 permission, 404 unknown id / partner, 409 rules with `code`.
 */

export const PAYMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export const PAYMENT_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** Methods accepted for a NEW payment: paid on site in cash, or by bank transfer. The other
 *  values stay readable (older records, list filter) but are refused on creation. */
export const PAYMENT_METHODS_ACCEPTED = ['CASH', 'BANK_TRANSFER'] as const satisfies readonly PaymentMethod[];
export type PaymentMethodAccepted = (typeof PAYMENT_METHODS_ACCEPTED)[number];

export const PAYMENT_PARTNER_TYPES = ['customer', 'supplier'] as const;
export type PaymentPartnerType = (typeof PAYMENT_PARTNER_TYPES)[number];

export const PAYMENT_SORT_FIELDS = ['number', 'paidAt', 'amount', 'createdAt'] as const;
export type PaymentSortField = (typeof PAYMENT_SORT_FIELDS)[number];

export type PaymentErrorCode =
  | 'DOCUMENT_NOT_OPEN'
  | 'WRONG_PARTNER'
  | 'ALLOCATION_EXCEEDS_DUE'
  | 'ALLOCATIONS_EXCEED_AMOUNT'
  | 'DUPLICATE_DOCUMENT'
  | 'PARTNER_INACTIVE';

export interface PaymentConflictError {
  statusCode: 409;
  code: PaymentErrorCode;
  message: string;
}

export interface PaymentPartnerRef {
  id: string;
  code: string;
  name: string;
}

export interface PaymentListItem {
  id: string;
  number: string;
  direction: PaymentDirection;
  method: PaymentMethod;
  /** Customer (IN) or supplier (OUT) */
  partner: PaymentPartnerRef;
  paidAt: string;
  reference: string | null;
  amount: string;
  allocated: string;
  /** amount − allocated */
  unallocated: string;
  /** Number of documents paid */
  allocationCount: number;
  createdAt: string;
}

export interface PaymentAllocationLine {
  documentId: string;
  /** INV-… / BILL-… */
  number: string;
  type: 'CUSTOMER_INVOICE' | 'SUPPLIER_BILL';
  issueDate: string;
  dueDate: string | null;
  total: string;
  /** Current status of the document */
  status: string;
  amount: string;
}

export interface PaymentDetail extends PaymentListItem {
  notes: string | null;
  currency: string;
  createdBy: { id: string; fullName: string };
  allocations: PaymentAllocationLine[];
}

export interface PaymentAllocationInput {
  /** Invoice (IN) or bill (OUT) id */
  documentId: string;
  /** > 0, <= amount due */
  amount: string;
}

export interface PaymentInput {
  direction: PaymentDirection;
  /** Customer id (IN) or supplier id (OUT) */
  partnerId: string;
  method: PaymentMethod;
  /** > 0, 2 decimals */
  amount: string;
  /** YYYY-MM-DD, default today */
  paidAt?: string;
  /** Cheque number, bank reference… */
  reference?: string | null;
  notes?: string | null;
  /** May be empty (advance) */
  allocations?: PaymentAllocationInput[];
}

export interface PaymentLookups {
  currency: string;
}

export interface PaymentPartnerOption extends PaymentPartnerRef {
  /** Σ amount due of the open documents */
  openBalance: string;
  openDocuments: number;
}

export interface PaymentOpenDocument {
  id: string;
  number: string;
  type: 'CUSTOMER_INVOICE' | 'SUPPLIER_BILL';
  status: string;
  issueDate: string;
  dueDate: string | null;
  /** Supplier's own bill number (bills) */
  partnerRef: string | null;
  total: string;
  amountPaid: string;
  /** Posted credit notes linked to the document */
  credited: string;
  amountDue: string;
  overdue: boolean;
}

export type PaymentStatementEntryKind = 'INVOICE' | 'CREDIT_NOTE' | 'PAYMENT';

export interface PaymentStatementEntry {
  date: string;
  kind: PaymentStatementEntryKind;
  /** Document or payment id (link) */
  id: string;
  number: string;
  /** Payment method, supplier ref… */
  reference: string | null;
  /** Increases the balance (invoice / bill) */
  debit: string;
  /** Decreases the balance (credit note, payment) */
  credit: string;
  /** Running balance after this entry */
  balance: string;
}

export interface PaymentStatement {
  partnerType: PaymentPartnerType;
  partner: PaymentPartnerRef & { email: string | null; phone: string | null; address: string | null; taxId: string | null };
  currency: string;
  dateFrom: string;
  dateTo: string;
  openingBalance: string;
  totalInvoiced: string;
  totalCredited: string;
  totalPaid: string;
  closingBalance: string;
  entries: PaymentStatementEntry[];
}

export const PAYMENT_AGING_BUCKETS = ['d0_30', 'd31_60', 'd61_90', 'd90_plus'] as const;
export type PaymentAgingBucket = (typeof PAYMENT_AGING_BUCKETS)[number];

export interface PaymentAgingAmounts {
  d0_30: string;
  d31_60: string;
  d61_90: string;
  d90_plus: string;
  /** Unallocated payments and unlinked credit notes (<= 0) */
  unapplied: string;
  /** Σ buckets + unapplied */
  total: string;
}

export interface PaymentAgingRow extends PaymentAgingAmounts {
  partner: PaymentPartnerRef;
  openDocuments: number;
}

export interface PaymentAgingReport {
  partnerType: PaymentPartnerType;
  asOf: string;
  currency: string;
  rows: PaymentAgingRow[];
  totals: PaymentAgingAmounts;
}
