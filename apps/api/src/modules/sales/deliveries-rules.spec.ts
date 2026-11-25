import { Prisma } from '@prisma/client';
import {
  checkQuantities,
  creditableQty,
  creditEstimate,
  documentDiscountFactor,
  fromBase,
  netBaseUnitPrice,
  netLineUnitPrice,
  orderStatusFromLines,
  remainingToDeliver,
  returnLineTotals,
  returnUnitCost,
  toBase,
} from './deliveries-rules';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('deliveries rules', () => {
  it('derives the order status from delivered quantities', () => {
    expect(orderStatusFromLines([{ quantity: 10, deliveredQty: 0 }, { quantity: 5, deliveredQty: 0 }])).toBe('CONFIRMED');
    expect(orderStatusFromLines([{ quantity: 10, deliveredQty: 4 }, { quantity: 5, deliveredQty: 0 }])).toBe(
      'PARTIALLY_DELIVERED',
    );
    expect(orderStatusFromLines([{ quantity: 10, deliveredQty: 10 }, { quantity: 5, deliveredQty: 5 }])).toBe('DELIVERED');
  });

  it('computes what is left to deliver, floored at 0', () => {
    expect(remainingToDeliver(10, 4).toString()).toBe('6');
    expect(remainingToDeliver(10, 12).toString()).toBe('0');
  });

  it('sums requested quantities per line, skips zeros and reports over-quantities and unknown lines', () => {
    const max = new Map([
      ['a', D(5)],
      ['b', D(2)],
    ]);
    const r = checkQuantities(
      [
        { salesOrderLineId: 'a', quantity: '3' },
        { salesOrderLineId: 'a', quantity: '2' },
        { salesOrderLineId: 'b', quantity: '0' },
      ],
      max,
    );
    expect(r.over).toEqual([]);
    expect(r.wanted.get('a')!.toString()).toBe('5');
    expect(r.wanted.has('b')).toBe(false);

    const over = checkQuantities(
      [
        { salesOrderLineId: 'a', quantity: '5.0001' },
        { salesOrderLineId: 'zz', quantity: '1' },
      ],
      max,
    );
    expect(over.over).toEqual([{ salesOrderLineId: 'a', requested: '5.0001', max: '5' }]);
    expect(over.unknown).toEqual(['zz']);
  });

  it('converts between line units and base units', () => {
    expect(toBase('2.5', 24).toString()).toBe('60');
    expect(fromBase(60, 24).toString()).toBe('2.5');
    expect(fromBase(5, 0).toString()).toBe('5');
  });

  it('values a return at the average cost of the deliveries, else the current cost', () => {
    expect(returnUnitCost([{ baseQty: 10, unitCost: 2 }, { baseQty: 30, unitCost: 3 }], 9).toString()).toBe('2.75');
    expect(returnUnitCost([], '4.12345').toString()).toBe('4.1235');
  });

  it('folds line and document discounts into the net price', () => {
    expect(documentDiscountFactor(null, 0, 100).toString()).toBe('1');
    expect(documentDiscountFactor('PERCENT', 10, 100).toString()).toBe('0.9');
    expect(documentDiscountFactor('AMOUNT', 25, 100).toString()).toBe('0.75');
    // 60 per CTN of 24, 10 % line discount, 10 % document discount -> 60 x 0.9 x 0.9 / 24
    expect(netBaseUnitPrice(60, 10, 24, D('0.9')).toString()).toBe('2.025');
    expect(netLineUnitPrice(60, 10, D('0.9')).toString()).toBe('48.6');
  });

  it('credits only what was billed and is not kept any more', () => {
    // delivered 10, invoiced 10, return 3 -> keeps 7, billed 10 -> credit 3
    expect(creditableQty(3, 10, 0, 7).toString()).toBe('3');
    // invoiced 8 only -> credit 1
    expect(creditableQty(3, 8, 0, 7).toString()).toBe('1');
    // nothing invoiced -> nothing to credit
    expect(creditableQty(3, 0, 0, 7).toString()).toBe('0');
    // a previous return already credited 3 of the 10 invoiced; second return of 2 keeps 5 -> credit 2
    expect(creditableQty(2, 10, 3, 5).toString()).toBe('2');
  });

  it('estimates a credit note total and values return lines', () => {
    expect(creditEstimate([{ quantity: 2, unitPrice: 60, discountPct: 0, taxRate: 19 }]).toFixed(2)).toBe('142.80');
    const t = returnLineTotals(48, '2.5', 19);
    expect([t.lineSubtotal.toFixed(2), t.lineTax.toFixed(2), t.lineTotal.toFixed(2)]).toEqual(['120.00', '22.80', '142.80']);
  });
});
