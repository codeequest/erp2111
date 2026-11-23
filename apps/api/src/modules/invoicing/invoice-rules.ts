import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { InvoiceStatus } from '@erp/shared';
import { D, DocumentDiscount, Num, round4 } from '../../common/document-totals';

/** Pure business rules of customer invoices / credit notes (unit-tested). */

type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

export type InvoiceAction = 'edit' | 'post' | 'cancel' | 'creditNote';

export interface InvoiceStateContext {
  type: 'CUSTOMER_INVOICE' | 'CUSTOMER_CREDIT_NOTE';
  amountPaid: Dec;
  /** Payment allocations recorded against the document */
  allocationCount: number;
  /** Active (not cancelled) credit notes of an invoice */
  activeCreditNotes: number;
  /** Invoices: total − active credit notes */
  creditableRemaining: Dec;
}

/** Why an action is refused (null = allowed). Used by the service (409) and the detail `can` flags. */
export function refusal(status: InvoiceStatus, action: InvoiceAction, ctx: InvoiceStateContext): string | null {
  switch (action) {
    case 'edit':
    case 'post':
      return status === 'DRAFT' ? null : 'NOT_DRAFT';
    case 'cancel':
      if (status === 'DRAFT') return null;
      if (status === 'CANCELLED') return 'ALREADY_CANCELLED';
      if (ctx.amountPaid.gt(0) || ctx.allocationCount > 0) return 'HAS_PAYMENTS';
      if (ctx.activeCreditNotes > 0) return 'HAS_CREDIT_NOTES';
      return null;
    case 'creditNote':
      if (ctx.type !== 'CUSTOMER_INVOICE') return 'NOT_AN_INVOICE';
      if (!['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(status)) return 'NOT_POSTED';
      if (!ctx.creditableRemaining.gt(0)) return 'FULLY_CREDITED';
      return null;
  }
}

/**
 * Quantity of a sales order line still to invoice (in the line's unit):
 * delivered − invoiced (active invoices, drafts included) + credited for a customer return, floored at 0.
 */
export function invoiceableQty(delivered: Num, invoiced: Num, returnCredited: Num = 0): Dec {
  const q = D(delivered).sub(D(invoiced)).add(D(returnCredited));
  return q.gt(0) ? q : ZERO;
}

/**
 * A document discount applied to a subset of the source lines (partial invoice / credit note):
 * a percentage is kept, an amount becomes the equivalent percentage of the source subtotal.
 */
export function proratedDiscount(
  type: 'PERCENT' | 'AMOUNT' | null | undefined,
  value: Num,
  sourceSubtotal: Num,
): DocumentDiscount | null {
  if (!type || !D(value).gt(0)) return null;
  if (type === 'PERCENT') return { type, value: D(value) };
  const sub = D(sourceSubtotal);
  if (!sub.gt(0)) return null;
  const pct = round4(Prisma.Decimal.min(D(value), sub).mul(100).div(sub));
  return { type: 'PERCENT', value: pct };
}

/** Credit note ceiling: the new credit total may not exceed what the invoice has left to credit. */
export function creditRemaining(invoiceTotal: Num, otherActiveCredits: Num): Dec {
  const r = D(invoiceTotal).sub(D(otherActiveCredits));
  return r.gt(0) ? r : ZERO;
}

export function exceedsCredit(creditTotal: Num, invoiceTotal: Num, otherActiveCredits: Num): boolean {
  return D(creditTotal).gt(creditRemaining(invoiceTotal, otherActiveCredits));
}

/** Due date = issue date + payment term (days), both as UTC date-only values. */
export function dueDateFor(issueDate: Date, paymentTermDays: number): Date {
  return new Date(issueDate.getTime() + paymentTermDays * 86_400_000);
}

/** Temporary unique number of a draft (the final number is given when posting). */
export function draftNumber(): string {
  return `DRAFT-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
}

/** Status after payments (T11 updates amountPaid). */
export function paymentStatus(total: Num, amountPaid: Num): InvoiceStatus {
  const paid = D(amountPaid);
  if (!paid.gt(0)) return 'POSTED';
  return paid.gte(D(total)) ? 'PAID' : 'PARTIALLY_PAID';
}

export function isOverdue(status: InvoiceStatus, dueDate: Date | null, today: Date): boolean {
  return (status === 'POSTED' || status === 'PARTIALLY_PAID') && dueDate != null && dueDate < today;
}
