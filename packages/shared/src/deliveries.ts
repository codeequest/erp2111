/**
 * API contract types for this module, shared by the API and the web app.
 * Owned by the task that builds the module (see docs/suivi.md).
 * Money and quantities are sent as strings. Prefix exported names to avoid clashes (Dn / Ret).
 *
 * T9 — Deliveries (delivery notes, stock OUT) and customer returns (stock IN + credit note).
 * All routes under /api/v1, JSON. Errors: Nest's { statusCode, message } plus `code` on 409 / 422 —
 * 400 validation (message: string | string[]), 403 missing permission, 404 unknown id,
 * 409 order not in a deliverable / returnable status (code ORDER_NOT_DELIVERABLE / ORDER_NOT_RETURNABLE),
 * 422 quantity above what is left (code QUANTITY_EXCEEDS_REMAINING / QUANTITY_EXCEEDS_RETURNABLE, `lines`),
 * 422 not enough stock in the warehouse (from StockService, message names the SKU; no `code`).
 *
 * Deliveries (prefix /api/v1/sales/deliveries) — read: sales.order.read, create: sales.delivery.create
 *  - GET  /?salesOrderId=&customerId=&from=&to=&search=&page=&pageSize=   Paginated<DnListItem>
 *         from / to: YYYY-MM-DD on the delivery date; search: DN number, order number, customer name / code.
 *  - GET  /from-order/:salesOrderId     DnOrderPrefill (per line: ordered, delivered, remaining, on hand)
 *  - GET  /:id                          DnDetail (unitCost only with inventory.cost.view)
 *  - POST /    DnInput -> DnDetail (201)
 *         Order CONFIRMED or PARTIALLY_DELIVERED. Lines with quantity 0 are ignored; at least one > 0.
 *         Each quantity <= ordered - delivered of that line (in the order line unit).
 *         One transaction: number DN-YYYY-NNNNN, stock OUT (type DELIVERY, - quantity x unitFactor base units,
 *         at the current average cost, stored in DeliveryLine.unitCost) from the order's warehouse,
 *         SalesOrderLine.deliveredQty += quantity, order status -> PARTIALLY_DELIVERED or DELIVERED, audit log.
 *  - GET  /:id/pdf?lang=en|fr|ar        delivery note PDF (no prices). Arabic prints in English.
 *
 * Customer returns (prefix /api/v1/sales/returns) — read: sales.order.read, create: sales.return.create
 *  - GET  /?salesOrderId=&customerId=&from=&to=&search=&page=&pageSize=   Paginated<RetListItem>
 *  - GET  /from-order/:salesOrderId     RetOrderPrefill (per line: delivered, returned, returnable, prices)
 *  - GET  /:id                          RetDetail
 *  - POST /    RetInput -> RetDetail (201)
 *         Order CONFIRMED, PARTIALLY_DELIVERED or DELIVERED with goods delivered. Each quantity (order line
 *         unit) <= delivered (all delivery notes) - already returned of that line. `reason` required.
 *         One transaction: number RET-YYYY-NNNNN, stock IN (type CUSTOMER_RETURN, + quantity x unitFactor
 *         base units, valued at the average cost of the line's deliveries, else the current average cost),
 *         return lines (quantity in BASE units, unitPrice = net price per base unit after line and
 *         document discounts, taxRate and salesOrderLineId copied from the order line),
 *         SalesOrderLine.deliveredQty -= quantity (T10 rule: returned goods are no longer "delivered"),
 *         order status recomputed (DELIVERED / PARTIALLY_DELIVERED / CONFIRMED: returned goods may be
 *         delivered again, e.g. a replacement), audit log, and the automatic credit note (below).
 *
 * Automatic credit note of a return (InvoiceService.createCreditNote, linked by customerReturnId, POSTED):
 *   per line, credited quantity = min(returned, posted invoiced - already credited for returns - kept),
 *   kept = delivered net of returns after this return. So only what the customer was billed for and no
 *   longer keeps is credited. Nothing billed (no posted invoice, or the posted invoices bill less than
 *   what is kept) -> no credit note: the next invoice simply bills the lower delivered quantity.
 *   The credit note references the latest posted invoice of the order when its remaining creditable
 *   amount covers it (the invoice's document discount then applies), otherwise it is made for the
 *   customer alone (order discounts folded into the unit price). Left DRAFT if the customer is inactive.
 */
import type { Paginated } from './products';
import type { SalesOrderStatus, SalesPartyRef } from './sales';

export type DeliveryErrorCode =
  | 'ORDER_NOT_DELIVERABLE'
  | 'QUANTITY_EXCEEDS_REMAINING'
  | 'ORDER_NOT_RETURNABLE'
  | 'QUANTITY_EXCEEDS_RETURNABLE';

/** Body of 409 / 422 errors raised by deliveries and returns (except stock shortages). */
export interface DeliveryError {
  statusCode: 409 | 422;
  code: DeliveryErrorCode;
  message: string;
  /** For quantity errors: the offending lines */
  lines?: { salesOrderLineId: string; requested: string; max: string }[];
}

export interface DnOrderRef {
  id: string;
  number: string;
  status: SalesOrderStatus;
}

export interface DnProductRef {
  id: string;
  sku: string;
  name: string;
}

export interface DnUnitRef {
  id: string;
  code: string;
  name: string;
}

export interface DnListQuery {
  salesOrderId?: string;
  customerId?: string;
  /** YYYY-MM-DD */
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

// ── Deliveries ──────────────────────────────────────────────────────────────

export interface DnListItem {
  id: string;
  /** DN-YYYY-NNNNN */
  number: string;
  /** ISO date-time */
  deliveredAt: string;
  salesOrder: DnOrderRef;
  customer: SalesPartyRef;
  warehouse: SalesPartyRef;
  lineCount: number;
  createdBy: { id: string; fullName: string };
  createdAt: string;
}

export interface DnLine {
  id: string;
  salesOrderLineId: string;
  lineNo: number;
  product: DnProductRef;
  unit: DnUnitRef;
  /** Base units per unit of the line */
  unitFactor: string;
  /** In the order line unit */
  quantity: string;
  /** quantity x unitFactor */
  baseQuantity: string;
  baseUnit: DnUnitRef;
  /** Average cost per base unit at delivery time. inventory.cost.view only */
  unitCost?: string;
}

export interface DnDetail extends Omit<DnListItem, 'lineCount'> {
  customer: SalesPartyRef & { address: string | null; phone: string | null; email: string | null };
  notes: string | null;
  lines: DnLine[];
  /** Cost of the goods delivered (sum base qty x unitCost). inventory.cost.view only */
  costTotal?: string;
}

export interface DnLineInput {
  salesOrderLineId: string;
  /** Order line unit, > 0 (0 = line skipped), <= remaining */
  quantity: string;
}

export interface DnInput {
  salesOrderId: string;
  /** YYYY-MM-DD, default today */
  deliveredAt?: string;
  notes?: string | null;
  lines: DnLineInput[];
}

export interface DnPrefillLine {
  salesOrderLineId: string;
  lineNo: number;
  product: DnProductRef;
  unit: DnUnitRef;
  unitFactor: string;
  baseUnit: DnUnitRef;
  ordered: string;
  /** Net delivered (SalesOrderLine.deliveredQty) */
  delivered: string;
  /** ordered - delivered, floored at 0 */
  remaining: string;
  /** On hand in the order's warehouse, in BASE units */
  onHand: string;
}

export interface DnOrderPrefill {
  order: DnOrderRef & { customer: SalesPartyRef; warehouse: SalesPartyRef; orderDate: string };
  /** Status allows a delivery and something is left to deliver */
  deliverable: boolean;
  allowNegativeStock: boolean;
  lines: DnPrefillLine[];
}

// ── Customer returns ────────────────────────────────────────────────────────

export interface RetCreditNoteRef {
  id: string;
  number: string;
  status: string;
  total: string;
}

export interface RetListItem {
  id: string;
  /** RET-YYYY-NNNNN */
  number: string;
  returnedAt: string;
  reason: string | null;
  salesOrder: DnOrderRef | null;
  customer: SalesPartyRef;
  warehouse: SalesPartyRef;
  lineCount: number;
  /** Value of the returned goods incl. tax (sum of the lines) */
  total: string;
  creditNote: RetCreditNoteRef | null;
  createdBy: { id: string; fullName: string };
  createdAt: string;
}

export interface RetLine {
  id: string;
  salesOrderLineId: string | null;
  product: DnProductRef;
  /** Order line unit (base unit when not linked to an order line) */
  unit: DnUnitRef;
  unitFactor: string;
  /** In the order line unit */
  quantity: string;
  /** Stored quantity, base units */
  baseQuantity: string;
  baseUnit: DnUnitRef;
  /** Net price per base unit (after line and document discounts, excl. tax) */
  unitPrice: string;
  taxRate: string;
  /** baseQuantity x unitPrice */
  lineSubtotal: string;
  lineTax: string;
  lineTotal: string;
}

export interface RetDetail extends Omit<RetListItem, 'lineCount'> {
  subtotal: string;
  taxTotal: string;
  lines: RetLine[];
}

export interface RetLineInput {
  salesOrderLineId: string;
  /** Order line unit, > 0 (0 = line skipped), <= returnable */
  quantity: string;
}

export interface RetInput {
  salesOrderId: string;
  /** YYYY-MM-DD, default today */
  returnedAt?: string;
  /** Required, 1–500 characters */
  reason: string;
  lines: RetLineInput[];
}

export interface RetPrefillLine {
  salesOrderLineId: string;
  lineNo: number;
  product: DnProductRef;
  unit: DnUnitRef;
  unitFactor: string;
  ordered: string;
  /** Delivered by all delivery notes (before returns) */
  delivered: string;
  returned: string;
  /** delivered - returned */
  returnable: string;
  /** Order line price per line unit, discount and tax */
  unitPrice: string;
  discountPct: string;
  taxRate: string;
}

export interface RetOrderPrefill {
  order: DnOrderRef & { customer: SalesPartyRef; warehouse: SalesPartyRef; orderDate: string };
  returnable: boolean;
  /** A posted invoice exists for the order: a credit note will be issued for billed goods */
  hasPostedInvoice: boolean;
  lines: RetPrefillLine[];
}
