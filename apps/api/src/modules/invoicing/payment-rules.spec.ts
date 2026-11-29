import {
  addAgingDocument,
  addUnapplied,
  agingAmounts,
  agingBucket,
  amountDue,
  autoAllocate,
  buildStatement,
  checkAllocations,
  daysPastDue,
  emptyAging,
  isCalendarDate,
  PaymentRuleError,
  statusAfterPayment,
  AllocatableDocument,
} from './payment-rules';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function docs(...list: AllocatableDocument[]) {
  return new Map(list.map((x) => [x.id, x]));
}
const inv = (id: string, total: string, paid = '0', credited = '0', extra: Partial<AllocatableDocument> = {}): AllocatableDocument => ({
  id, number: `INV-${id}`, type: 'CUSTOMER_INVOICE', status: paid === '0' ? 'POSTED' : 'PARTIALLY_PAID',
  partnerId: 'c1', total, amountPaid: paid, credited, ...extra,
});

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof PaymentRuleError) return e.code;
    throw e;
  }
  return undefined;
}

describe('amount due and status', () => {
  it('deducts payments and linked credit notes, floored at 0', () => {
    expect(amountDue('100', '30', '20').toFixed(2)).toBe('50.00');
    expect(amountDue('100', '90', '20').toFixed(2)).toBe('0.00');
  });

  it('partial allocation → PARTIALLY_PAID, full → PAID, credit note counts', () => {
    expect(statusAfterPayment('100', '0')).toBe('POSTED');
    expect(statusAfterPayment('100', '40')).toBe('PARTIALLY_PAID');
    expect(statusAfterPayment('100', '40.00', '0')).toBe('PARTIALLY_PAID');
    expect(statusAfterPayment('100', '100')).toBe('PAID');
    expect(statusAfterPayment('100', '70', '30')).toBe('PAID');
    // two partial payments in a row
    const afterFirst = statusAfterPayment('250.50', '100');
    const afterSecond = statusAfterPayment('250.50', '250.50');
    expect([afterFirst, afterSecond]).toEqual(['PARTIALLY_PAID', 'PAID']);
  });
});

describe('checkAllocations', () => {
  const open = docs(inv('a', '100'), inv('b', '200', '150'), inv('c', '50', '0', '0', { partnerId: 'c2' }));

  it('accepts a split across several invoices and returns the allocated sum', () => {
    const sum = checkAllocations('200', 'c1', 'CUSTOMER_INVOICE', [
      { documentId: 'a', amount: '100' },
      { documentId: 'b', amount: '50' },
    ], open);
    expect(sum.toFixed(2)).toBe('150.00'); // 50 left as an advance
  });

  it('refuses an allocation above the amount due', () => {
    expect(code(() => checkAllocations('100', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'b', amount: '50.01' }], open)))
      .toBe('ALLOCATION_EXCEEDS_DUE');
  });

  it('refuses allocations above the payment amount', () => {
    expect(code(() => checkAllocations('120', 'c1', 'CUSTOMER_INVOICE', [
      { documentId: 'a', amount: '100' },
      { documentId: 'b', amount: '30' },
    ], open))).toBe('ALLOCATIONS_EXCEED_AMOUNT');
  });

  it('refuses another partner, a wrong type, a paid / draft document and duplicates', () => {
    expect(code(() => checkAllocations('10', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'c', amount: '10' }], open))).toBe('WRONG_PARTNER');
    expect(code(() => checkAllocations('10', 'c1', 'SUPPLIER_BILL', [{ documentId: 'a', amount: '10' }], open))).toBe('WRONG_PARTNER');
    const closed = docs(inv('p', '10', '10', '0', { status: 'PAID' }), inv('x', '10', '0', '0', { status: 'DRAFT' }));
    expect(code(() => checkAllocations('10', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'p', amount: '1' }], closed))).toBe('DOCUMENT_NOT_OPEN');
    expect(code(() => checkAllocations('10', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'x', amount: '1' }], closed))).toBe('DOCUMENT_NOT_OPEN');
    expect(code(() => checkAllocations('10', 'c1', 'CUSTOMER_INVOICE', [
      { documentId: 'a', amount: '1' },
      { documentId: 'a', amount: '1' },
    ], open))).toBe('DUPLICATE_DOCUMENT');
  });

  it('counts credit notes in the amount due', () => {
    const credited = docs(inv('k', '100', '0', '60'));
    expect(code(() => checkAllocations('50', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'k', amount: '41' }], credited))).toBe('ALLOCATION_EXCEEDS_DUE');
    expect(checkAllocations('50', 'c1', 'CUSTOMER_INVOICE', [{ documentId: 'k', amount: '40' }], credited).toFixed(2)).toBe('40.00');
  });
});

describe('autoAllocate', () => {
  it('pays the oldest documents first and stops when the amount is used', () => {
    const out = autoAllocate('130', [
      { id: 'old', amountDue: '100' },
      { id: 'mid', amountDue: '50' },
      { id: 'new', amountDue: '80' },
    ]);
    expect(out.map((a) => [a.documentId, a.amount.toString()])).toEqual([['old', '100'], ['mid', '30']]);
  });
});

describe('aging buckets', () => {
  it('uses the due date, else the issue date', () => {
    expect(daysPastDue(d('2026-03-31'), d('2026-03-01'), d('2026-01-01'))).toBe(30);
    expect(daysPastDue(d('2026-03-31'), null, d('2026-01-01'))).toBe(89);
  });

  it('puts each boundary in the right bucket', () => {
    expect(agingBucket(-10)).toBe('d0_30');
    expect(agingBucket(0)).toBe('d0_30');
    expect(agingBucket(30)).toBe('d0_30');
    expect(agingBucket(31)).toBe('d31_60');
    expect(agingBucket(60)).toBe('d31_60');
    expect(agingBucket(61)).toBe('d61_90');
    expect(agingBucket(90)).toBe('d61_90');
    expect(agingBucket(91)).toBe('d90_plus');
  });

  it('sums a partner by bucket, with advances and over-credits in unapplied', () => {
    const asOf = d('2026-06-30');
    let acc = emptyAging();
    acc = addAgingDocument(acc, { issueDate: d('2026-06-01'), dueDate: d('2026-07-01'), total: 100, paid: 0, credited: 0 }, asOf); // not due
    acc = addAgingDocument(acc, { issueDate: d('2026-04-01'), dueDate: d('2026-05-15'), total: 200, paid: 50, credited: 0 }, asOf); // 46 days
    acc = addAgingDocument(acc, { issueDate: d('2026-02-01'), dueDate: null, total: 80, paid: 0, credited: 20 }, asOf); // 149 days
    acc = addAgingDocument(acc, { issueDate: d('2026-03-01'), dueDate: d('2026-04-15'), total: 60, paid: 60, credited: 10 }, asOf); // paid, over-credited 10
    acc = addUnapplied(acc, 25);
    expect(agingAmounts(acc)).toEqual({
      d0_30: '100.00', d31_60: '150.00', d61_90: '0.00', d90_plus: '60.00', unapplied: '-35.00', total: '275.00',
    });
    expect(acc.openDocuments).toBe(3);
  });
});

describe('statement', () => {
  const movements = [
    { date: d('2026-01-10'), kind: 'INVOICE' as const, id: 'i1', number: 'INV-1', reference: null, debit: 100, credit: 0 },
    { date: d('2026-01-20'), kind: 'PAYMENT' as const, id: 'p1', number: 'RCPT-1', reference: 'CASH', debit: 0, credit: 40 },
    { date: d('2026-02-05'), kind: 'PAYMENT' as const, id: 'p2', number: 'RCPT-2', reference: null, debit: 0, credit: 60 },
    { date: d('2026-02-05'), kind: 'INVOICE' as const, id: 'i2', number: 'INV-2', reference: null, debit: 250, credit: 0 },
    { date: d('2026-02-10'), kind: 'CREDIT_NOTE' as const, id: 'c1', number: 'CN-1', reference: null, debit: 0, credit: 50 },
    { date: d('2026-03-01'), kind: 'INVOICE' as const, id: 'i3', number: 'INV-3', reference: null, debit: 999, credit: 0 },
  ];

  it('computes the opening balance, running balance and totals of the period', () => {
    const s = buildStatement(movements, d('2026-02-01'), d('2026-02-28'));
    expect(s.openingBalance.toFixed(2)).toBe('60.00');
    expect(s.entries.map((e) => [e.number, e.balance])).toEqual([
      ['INV-2', '310.00'], // invoices before payments on the same day
      ['RCPT-2', '250.00'],
      ['CN-1', '200.00'],
    ]);
    expect(s.totalInvoiced.toFixed(2)).toBe('250.00');
    expect(s.totalPaid.toFixed(2)).toBe('60.00');
    expect(s.totalCredited.toFixed(2)).toBe('50.00');
    expect(s.closingBalance.toFixed(2)).toBe('200.00');
  });

  it('closing = opening + invoiced − credited − paid', () => {
    const s = buildStatement(movements, d('2026-01-01'), d('2026-12-31'));
    expect(s.openingBalance.toFixed(2)).toBe('0.00');
    expect(s.closingBalance.toFixed(2)).toBe(
      s.openingBalance.add(s.totalInvoiced).sub(s.totalCredited).sub(s.totalPaid).toFixed(2),
    );
    expect(s.closingBalance.toFixed(2)).toBe('1199.00');
  });
});

describe('isCalendarDate', () => {
  it('accepts real days only', () => {
    expect(['2026-01-01', '2026-12-31', '2028-02-29', '2000-02-29'].every(isCalendarDate)).toBe(true);
    expect(['2026-02-30', '2026-02-29', '1900-02-29', '2026-13-45', '2026-00-01', '2026-01-00', '2026-1-1', ' 2026-01-01', '', null, 20260101]
      .some((v) => isCalendarDate(v))).toBe(false);
  });
});
