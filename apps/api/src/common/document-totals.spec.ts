import { computeLine, computeTotals } from './document-totals';

describe('document totals', () => {
  it('computes a line with discount', () => {
    expect(computeLine({ quantity: 3, unitPrice: '10.00', discountPct: 10 }).toString()).toBe('27');
  });

  it('computes tax per line and totals', () => {
    const t = computeTotals([
      { quantity: 2, unitPrice: '100', taxRate: 19 },
      { quantity: 1, unitPrice: '50', discountPct: 10, taxRate: 7 },
    ]);
    expect(t.subtotal.toString()).toBe('245');
    expect(t.taxTotal.toString()).toBe('41.15'); // 38 + 3.15
    expect(t.total.toString()).toBe('286.15');
    expect(t.discountTotal.toString()).toBe('5');
  });

  it('spreads a document discount without losing cents', () => {
    const t = computeTotals(
      [
        { quantity: 1, unitPrice: '33.33', taxRate: 0 },
        { quantity: 1, unitPrice: '33.33', taxRate: 0 },
        { quantity: 1, unitPrice: '33.34', taxRate: 0 },
      ],
      { type: 'AMOUNT', value: 10 },
    );
    const shares = t.lines.reduce((s, l) => s + Number(l.docDiscount), 0);
    expect(shares.toFixed(2)).toBe('10.00');
    expect(t.total.toString()).toBe('90');
  });

  it('caps an amount discount at the subtotal', () => {
    const t = computeTotals([{ quantity: 1, unitPrice: 5 }], { type: 'AMOUNT', value: 50 });
    expect(t.total.toString()).toBe('0');
  });
});
