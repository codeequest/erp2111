import { Prisma } from '@prisma/client';
import { canTransition, checkCredit, defaultUnitPrice, findShortages, lineMargin, stripCosts } from './sales-rules';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('sales rules — status transitions', () => {
  it('only a quotation can be edited or confirmed', () => {
    expect(canTransition('QUOTATION', 'edit')).toBe(true);
    expect(canTransition('QUOTATION', 'confirm')).toBe(true);
    for (const s of ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED'] as const) {
      expect(canTransition(s, 'edit')).toBe(false);
      expect(canTransition(s, 'confirm')).toBe(false);
    }
  });

  it('cancels a quotation, or a confirmed order without delivery nor invoice', () => {
    expect(canTransition('QUOTATION', 'cancel')).toBe(true);
    expect(canTransition('CONFIRMED', 'cancel')).toBe(true);
    expect(canTransition('CONFIRMED', 'cancel', { hasDeliveries: true })).toBe(false);
    expect(canTransition('CONFIRMED', 'cancel', { hasInvoices: true })).toBe(false);
    expect(canTransition('PARTIALLY_DELIVERED', 'cancel')).toBe(false);
    expect(canTransition('DELIVERED', 'cancel')).toBe(false);
    expect(canTransition('CANCELLED', 'cancel')).toBe(false);
  });
});

describe('sales rules — credit limit', () => {
  it('passes without a limit or within it (equal is allowed)', () => {
    expect(checkCredit(null, D(1e9), D(1))).toBeNull();
    expect(checkCredit(D(1000), D(400), D(600))).toBeNull();
  });

  it('refuses balance + total above the limit, with the details', () => {
    expect(checkCredit(D(1000), D(400), D('600.01'))).toEqual({
      creditLimit: '1000.00',
      balance: '400.00',
      orderTotal: '600.01',
      projected: '1000.01',
      excess: '0.01',
    });
  });

  it('a credit note (negative balance) leaves more room', () => {
    expect(checkCredit(D(100), D(-50), D(150))).toBeNull();
  });
});

describe('sales rules — stock check', () => {
  const line = (productId: string, qty: number, factor = 1) => ({
    productId,
    sku: productId.toUpperCase(),
    name: `Product ${productId}`,
    unitCode: 'PCS',
    quantity: D(qty),
    unitFactor: D(factor),
  });

  it('converts to base units and sums the lines of the same product', () => {
    // 2 cartons of 12 + 5 pieces = 29 pieces needed
    const avail = new Map([['a', D(28)]]);
    expect(findShortages([line('a', 2, 12), line('a', 5)], avail)).toEqual([
      { productId: 'a', sku: 'A', name: 'Product a', unitCode: 'PCS', required: '29', available: '28' },
    ]);
    expect(findShortages([line('a', 2, 12), line('a', 5)], new Map([['a', D(29)]]))).toEqual([]);
  });

  it('a product with no stock row has 0 available', () => {
    expect(findShortages([line('b', 1)], new Map())).toHaveLength(1);
  });
});

describe('sales rules — prices and margins', () => {
  it('default price = sale price x unit factor', () => {
    expect(defaultUnitPrice(D('2.5'), D(24)).toString()).toBe('60');
  });

  it('margin on the net sale: cost = unit cost x factor x qty', () => {
    const m = lineMargin(
      { quantity: D(2), unitPrice: D(60), discountPct: D(0), taxRate: D(19), unitFactor: D(24), unitCost: D(2) },
      D(120),
    );
    expect(m.lineCost.toFixed(2)).toBe('96.00');
    expect(m.margin.toFixed(2)).toBe('24.00');
    expect(m.marginPercent?.toFixed(2)).toBe('20.00');
    expect(lineMargin({ quantity: D(1), unitPrice: D(0), discountPct: D(0), taxRate: D(0), unitFactor: D(1), unitCost: D(1) }, D(0)).marginPercent).toBeNull();
  });

  it('stripCosts removes every cost and margin field', () => {
    const out = stripCosts({
      costTotal: '1',
      marginTotal: '2',
      marginPercent: '3',
      total: '10',
      lines: [{ id: 'l1', unitPrice: '5', unitCost: '1', lineCost: '1', margin: '4', marginPercent: '80' }],
    });
    expect(out).toEqual({ total: '10', lines: [{ id: 'l1', unitPrice: '5' }] });
  });
});
