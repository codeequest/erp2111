import { Prisma } from '@prisma/client';
import {
  creditRemaining,
  draftNumber,
  dueDateFor,
  exceedsCredit,
  invoiceableQty,
  isOverdue,
  paymentStatus,
  proratedDiscount,
  refusal,
  InvoiceStateContext,
} from './invoice-rules';

const D = (v: string | number) => new Prisma.Decimal(v);

const ctx = (over: Partial<InvoiceStateContext> = {}): InvoiceStateContext => ({
  type: 'CUSTOMER_INVOICE',
  amountPaid: D(0),
  allocationCount: 0,
  activeCreditNotes: 0,
  creditableRemaining: D(100),
  ...over,
});

describe('invoiceableQty', () => {
  it('is delivered minus invoiced', () => {
    expect(invoiceableQty(10, 4).toString()).toBe('6');
  });
  it('is 0 when nothing is delivered', () => {
    expect(invoiceableQty(0, 0).toString()).toBe('0');
  });
  it('never goes below 0', () => {
    expect(invoiceableQty(3, 5).toString()).toBe('0');
  });
  it('adds back quantities credited for a customer return', () => {
    // delivered 8 after a return of 2 (T9 lowers deliveredQty), 10 invoiced, 2 credited for the return
    expect(invoiceableQty(8, 10, 2).toString()).toBe('0');
    // then 2 more delivered: they can be invoiced again
    expect(invoiceableQty(10, 10, 2).toString()).toBe('2');
  });
});

describe('refusal (statuses and immutability)', () => {
  it('allows editing and posting a draft only', () => {
    expect(refusal('DRAFT', 'edit', ctx())).toBeNull();
    expect(refusal('DRAFT', 'post', ctx())).toBeNull();
    for (const s of ['POSTED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const) {
      expect(refusal(s, 'edit', ctx())).toBe('NOT_DRAFT');
      expect(refusal(s, 'post', ctx())).toBe('NOT_DRAFT');
    }
  });

  it('cancels a draft, or a posted invoice without payment nor credit note', () => {
    expect(refusal('DRAFT', 'cancel', ctx())).toBeNull();
    expect(refusal('POSTED', 'cancel', ctx())).toBeNull();
    expect(refusal('POSTED', 'cancel', ctx({ amountPaid: D('0.01') }))).toBe('HAS_PAYMENTS');
    expect(refusal('POSTED', 'cancel', ctx({ allocationCount: 1 }))).toBe('HAS_PAYMENTS');
    expect(refusal('PAID', 'cancel', ctx({ amountPaid: D(100) }))).toBe('HAS_PAYMENTS');
    expect(refusal('POSTED', 'cancel', ctx({ activeCreditNotes: 1 }))).toBe('HAS_CREDIT_NOTES');
    expect(refusal('CANCELLED', 'cancel', ctx())).toBe('ALREADY_CANCELLED');
  });

  it('credits posted invoices with something left to credit', () => {
    expect(refusal('POSTED', 'creditNote', ctx())).toBeNull();
    expect(refusal('PAID', 'creditNote', ctx())).toBeNull();
    expect(refusal('DRAFT', 'creditNote', ctx())).toBe('NOT_POSTED');
    expect(refusal('CANCELLED', 'creditNote', ctx())).toBe('NOT_POSTED');
    expect(refusal('POSTED', 'creditNote', ctx({ creditableRemaining: D(0) }))).toBe('FULLY_CREDITED');
    expect(refusal('POSTED', 'creditNote', ctx({ type: 'CUSTOMER_CREDIT_NOTE' }))).toBe('NOT_AN_INVOICE');
  });
});

describe('credit note ceiling', () => {
  it('is the invoice total minus the other active credit notes', () => {
    expect(creditRemaining('119.00', '19.00').toFixed(2)).toBe('100.00');
    expect(creditRemaining('100', '150').toFixed(2)).toBe('0.00');
  });
  it('accepts up to the remaining amount, refuses one cent more', () => {
    expect(exceedsCredit('100.00', '119.00', '19.00')).toBe(false);
    expect(exceedsCredit('100.01', '119.00', '19.00')).toBe(true);
    expect(exceedsCredit('0.01', '119.00', '119.00')).toBe(true);
  });
});

describe('proratedDiscount', () => {
  it('keeps a percentage', () => {
    expect(proratedDiscount('PERCENT', '10', '500')).toEqual({ type: 'PERCENT', value: D(10) });
  });
  it('turns an amount into the equivalent percentage of the source subtotal', () => {
    const d = proratedDiscount('AMOUNT', '50', '400');
    expect(d?.type).toBe('PERCENT');
    expect(d?.value.toString()).toBe('12.5');
  });
  it('returns null without discount', () => {
    expect(proratedDiscount(null, '0', '100')).toBeNull();
    expect(proratedDiscount('AMOUNT', '0', '100')).toBeNull();
  });
});

describe('dates, numbers, statuses', () => {
  it('due date = issue date + payment term', () => {
    const d = dueDateFor(new Date('2026-11-24T00:00:00.000Z'), 30);
    expect(d.toISOString().slice(0, 10)).toBe('2026-12-24');
  });
  it('draft numbers are temporary and unique', () => {
    const a = draftNumber();
    expect(a).toMatch(/^DRAFT-[0-9A-F]{12}$/);
    expect(draftNumber()).not.toBe(a);
  });
  it('payment status follows amountPaid', () => {
    expect(paymentStatus(100, 0)).toBe('POSTED');
    expect(paymentStatus(100, 40)).toBe('PARTIALLY_PAID');
    expect(paymentStatus(100, 100)).toBe('PAID');
  });
  it('overdue = unpaid posted invoice past its due date', () => {
    const today = new Date('2026-11-24T00:00:00.000Z');
    expect(isOverdue('POSTED', new Date('2026-11-23T00:00:00.000Z'), today)).toBe(true);
    expect(isOverdue('POSTED', new Date('2026-11-24T00:00:00.000Z'), today)).toBe(false);
    expect(isOverdue('PAID', new Date('2026-01-01T00:00:00.000Z'), today)).toBe(false);
    expect(isOverdue('DRAFT', new Date('2026-01-01T00:00:00.000Z'), today)).toBe(false);
  });
});
