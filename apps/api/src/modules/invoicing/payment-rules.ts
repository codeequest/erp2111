/**
 * Pure payment rules (no database), unit-tested in payment-rules.spec.ts:
 * amount due of a document, allocation checks, status after payment,
 * aging buckets and statement running balance.
 */
import { Prisma } from '@prisma/client';
import type {
  PaymentAgingAmounts,
  PaymentAgingBucket,
  PaymentErrorCode,
  PaymentStatementEntry,
  PaymentStatementEntryKind,
} from '@erp/shared';
import { D, Num } from '../../common/document-totals';

type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const DAY = 86_400_000;

/**
 * True for a real calendar day written YYYY-MM-DD ("2026-02-30" and "2026-13-45" are refused).
 */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Statuses a document can be paid in. */
export const PAYABLE_STATUSES = ['POSTED', 'PARTIALLY_PAID'] as const;
/** Statuses counted in statements and aging (posted, not cancelled). */
export const BOOKED_STATUSES = ['POSTED', 'PARTIALLY_PAID', 'PAID'] as const;

/** total − paid − credited, floored at 0. */
export function amountDue(total: Num, paid: Num, credited: Num = 0): Dec {
  const due = D(total).sub(D(paid)).sub(D(credited));
  return due.gt(0) ? due : ZERO;
}

/** Part of paid + credited above the total (credit the partner still holds), >= 0. */
export function overSettled(total: Num, paid: Num, credited: Num = 0): Dec {
  const over = D(paid).add(D(credited)).sub(D(total));
  return over.gt(0) ? over : ZERO;
}

/** Status of a posted document after payments: PAID when nothing is due. */
export function statusAfterPayment(total: Num, paid: Num, credited: Num = 0): 'POSTED' | 'PARTIALLY_PAID' | 'PAID' {
  if (!amountDue(total, paid, credited).gt(0)) return 'PAID';
  return D(paid).gt(0) ? 'PARTIALLY_PAID' : 'POSTED';
}

export interface AllocatableDocument {
  id: string;
  number: string;
  type: string;
  status: string;
  partnerId: string | null;
  total: Num;
  amountPaid: Num;
  credited: Num;
}

export interface AllocationRequest {
  documentId: string;
  amount: Num;
}

export class PaymentRuleError extends Error {
  constructor(
    public readonly code: PaymentErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Checks the allocations of a new payment. Throws PaymentRuleError (409) on the first problem.
 * `docs` must hold every requested document (unknown ids are reported by the caller as 404).
 */
export function checkAllocations(
  paymentAmount: Num,
  partnerId: string,
  documentType: string,
  allocations: AllocationRequest[],
  docs: Map<string, AllocatableDocument>,
): Dec {
  const seen = new Set<string>();
  let sum = ZERO;
  for (const a of allocations) {
    if (seen.has(a.documentId)) {
      throw new PaymentRuleError('DUPLICATE_DOCUMENT', `Document ${a.documentId} is allocated twice`);
    }
    seen.add(a.documentId);
    const doc = docs.get(a.documentId);
    if (!doc) throw new PaymentRuleError('DOCUMENT_NOT_OPEN', `Document ${a.documentId} not found`);
    if (doc.type !== documentType || doc.partnerId !== partnerId) {
      throw new PaymentRuleError('WRONG_PARTNER', `${doc.number} does not belong to this partner`);
    }
    if (!(PAYABLE_STATUSES as readonly string[]).includes(doc.status)) {
      throw new PaymentRuleError('DOCUMENT_NOT_OPEN', `${doc.number} cannot be paid (status ${doc.status})`);
    }
    const due = amountDue(doc.total, doc.amountPaid, doc.credited);
    if (D(a.amount).gt(due)) {
      throw new PaymentRuleError(
        'ALLOCATION_EXCEEDS_DUE',
        `${doc.number}: ${D(a.amount).toFixed(2)} is more than the amount due (${due.toFixed(2)})`,
      );
    }
    sum = sum.add(D(a.amount));
  }
  if (sum.gt(D(paymentAmount))) {
    throw new PaymentRuleError(
      'ALLOCATIONS_EXCEED_AMOUNT',
      `Allocations (${sum.toFixed(2)}) exceed the payment amount (${D(paymentAmount).toFixed(2)})`,
    );
  }
  return sum;
}

/**
 * Suggested split of an amount over open documents, oldest first (the web app does the same).
 * Documents must already be sorted.
 */
export function autoAllocate(amount: Num, documents: { id: string; amountDue: Num }[]): AllocationRequest[] {
  let left = D(amount);
  const out: AllocationRequest[] = [];
  for (const d of documents) {
    if (!left.gt(0)) break;
    const take = Prisma.Decimal.min(left, D(d.amountDue));
    if (take.gt(0)) {
      out.push({ documentId: d.id, amount: take });
      left = left.sub(take);
    }
  }
  return out;
}

// ─── Aging ───────────────────────────────────────────────────────────────────

/** Whole days between the reference date (due date, else issue date) and asOf (UTC dates). */
export function daysPastDue(asOf: Date, dueDate: Date | null, issueDate: Date): number {
  const ref = dueDate ?? issueDate;
  return Math.floor((asOf.getTime() - ref.getTime()) / DAY);
}

/** 0–30 includes documents not yet due. */
export function agingBucket(days: number): PaymentAgingBucket {
  if (days <= 30) return 'd0_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90_plus';
}

export interface AgingDocument {
  issueDate: Date;
  dueDate: Date | null;
  total: Num;
  paid: Num;
  credited: Num;
}

export type AgingAccumulator = Record<PaymentAgingBucket | 'unapplied', Dec> & { openDocuments: number };
export function emptyAging(): AgingAccumulator {
  return { d0_30: ZERO, d31_60: ZERO, d61_90: ZERO, d90_plus: ZERO, unapplied: ZERO, openDocuments: 0 };
}

/** Adds one document to a partner's aging (its over-settled part goes to unapplied). */
export function addAgingDocument(acc: AgingAccumulator, doc: AgingDocument, asOf: Date): AgingAccumulator {
  const due = amountDue(doc.total, doc.paid, doc.credited);
  const over = overSettled(doc.total, doc.paid, doc.credited);
  const next: AgingAccumulator = { ...acc, unapplied: acc.unapplied.sub(over) };
  if (due.gt(0)) {
    const b = agingBucket(daysPastDue(asOf, doc.dueDate, doc.issueDate));
    next[b] = next[b].add(due);
    next.openDocuments += 1;
  }
  return next;
}

/** Adds an unallocated amount (payment advance, unlinked credit note) as a negative unapplied value. */
export function addUnapplied(acc: AgingAccumulator, amount: Num): AgingAccumulator {
  return { ...acc, unapplied: acc.unapplied.sub(D(amount)) };
}

export function agingAmounts(acc: AgingAccumulator): PaymentAgingAmounts {
  const total = acc.d0_30.add(acc.d31_60).add(acc.d61_90).add(acc.d90_plus).add(acc.unapplied);
  return {
    d0_30: acc.d0_30.toFixed(2),
    d31_60: acc.d31_60.toFixed(2),
    d61_90: acc.d61_90.toFixed(2),
    d90_plus: acc.d90_plus.toFixed(2),
    unapplied: acc.unapplied.toFixed(2),
    total: total.toFixed(2),
  };
}

export function sumAging(list: AgingAccumulator[]): AgingAccumulator {
  return list.reduce(
    (a, b) => ({
      d0_30: a.d0_30.add(b.d0_30),
      d31_60: a.d31_60.add(b.d31_60),
      d61_90: a.d61_90.add(b.d61_90),
      d90_plus: a.d90_plus.add(b.d90_plus),
      unapplied: a.unapplied.add(b.unapplied),
      openDocuments: a.openDocuments + b.openDocuments,
    }),
    emptyAging(),
  );
}

export function isAgingEmpty(acc: AgingAccumulator): boolean {
  return [acc.d0_30, acc.d31_60, acc.d61_90, acc.d90_plus, acc.unapplied].every((v) => v.isZero());
}

// ─── Statement ───────────────────────────────────────────────────────────────

export interface StatementMovement {
  date: Date;
  kind: PaymentStatementEntryKind;
  id: string;
  number: string;
  reference: string | null;
  /** Invoice / bill total */
  debit: Num;
  /** Credit note total, payment amount */
  credit: Num;
}

const KIND_ORDER: Record<PaymentStatementEntryKind, number> = { INVOICE: 0, CREDIT_NOTE: 1, PAYMENT: 2 };

export interface StatementResult {
  openingBalance: Dec;
  totalInvoiced: Dec;
  totalCredited: Dec;
  totalPaid: Dec;
  closingBalance: Dec;
  entries: PaymentStatementEntry[];
}

/**
 * Opening balance = Σ (debit − credit) before dateFrom; entries of [dateFrom, dateTo] sorted by date
 * (invoices, then credit notes, then payments on the same day) with a running balance.
 * Movements after dateTo are ignored.
 */
export function buildStatement(movements: StatementMovement[], dateFrom: Date, dateTo: Date): StatementResult {
  let opening = ZERO;
  const inPeriod: StatementMovement[] = [];
  for (const m of movements) {
    if (m.date < dateFrom) opening = opening.add(D(m.debit)).sub(D(m.credit));
    else if (m.date <= dateTo) inPeriod.push(m);
  }
  inPeriod.sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.number.localeCompare(b.number),
  );
  let balance = opening;
  let invoiced = ZERO;
  let credited = ZERO;
  let paid = ZERO;
  const entries = inPeriod.map((m) => {
    balance = balance.add(D(m.debit)).sub(D(m.credit));
    invoiced = invoiced.add(D(m.debit));
    if (m.kind === 'PAYMENT') paid = paid.add(D(m.credit));
    else credited = credited.add(D(m.credit));
    return {
      date: m.date.toISOString().slice(0, 10),
      kind: m.kind,
      id: m.id,
      number: m.number,
      reference: m.reference,
      debit: D(m.debit).toFixed(2),
      credit: D(m.credit).toFixed(2),
      balance: balance.toFixed(2),
    };
  });
  return {
    openingBalance: opening,
    totalInvoiced: invoiced,
    totalCredited: credited,
    totalPaid: paid,
    closingBalance: balance,
    entries,
  };
}
