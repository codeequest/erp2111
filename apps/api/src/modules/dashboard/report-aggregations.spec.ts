import { BadRequestException } from '@nestjs/common';
import {
  lineFigures,
  localDate,
  marginPct,
  netSales,
  outstanding,
  periodKeys,
  previousMonthToDate,
  profitByCategory,
  profitByProduct,
  resolvePeriod,
  salesSeries,
  topProducts,
  type SaleLine,
} from './report-aggregations';

const P = {
  a: { sku: 'A-1', name: 'Apple', unitCode: 'PCS', categoryId: 'c1', categoryName: 'Fruit' },
  b: { sku: 'B-1', name: 'Banana', unitCode: 'PCS', categoryId: 'c1', categoryName: 'Fruit' },
  c: { sku: 'C-1', name: 'Cable', unitCode: 'M', categoryId: null, categoryName: null },
};

function line(
  productId: keyof typeof P | null,
  quantity: string,
  net: string,
  unitCost: string,
  extra: Partial<SaleLine> = {},
): SaleLine {
  return {
    kind: 'CUSTOMER_INVOICE',
    productId,
    product: productId ? P[productId] : null,
    quantity,
    unitFactor: '1',
    unitCost,
    lineTotal: net,
    lineTax: '0',
    ...extra,
  };
}

describe('dates and periods', () => {
  it('localDate uses the local calendar', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('defaults to the current month and validates the range', () => {
    expect(resolvePeriod({}, '2026-11-24')).toEqual({ from: '2026-11-01', to: '2026-11-24' });
    expect(resolvePeriod({ from: '2026-01-01', to: '2026-01-31' }, '2026-11-24')).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(() => resolvePeriod({ from: '2026-02-30' }, '2026-11-24')).toThrow(BadRequestException);
    expect(() => resolvePeriod({ from: '2026-11-25', to: '2026-11-24' }, '2026-11-24')).toThrow(
      'from must be on or before to',
    );
    expect(() => resolvePeriod({ from: '2025-01-01', to: '2026-03-01' }, '2026-11-24', 366)).toThrow(
      'cannot exceed 366 days',
    );
  });

  it('lists days and months of a period', () => {
    expect(periodKeys({ from: '2026-02-27', to: '2026-03-02' }, 'day')).toEqual([
      '2026-02-27',
      '2026-02-28',
      '2026-03-01',
      '2026-03-02',
    ]);
    expect(periodKeys({ from: '2025-11-15', to: '2026-02-01' }, 'month')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  it('previous month to date is clamped to the month length', () => {
    expect(previousMonthToDate('2026-11-24')).toEqual({ from: '2026-10-01', to: '2026-10-24' });
    expect(previousMonthToDate('2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousMonthToDate('2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-10' });
  });
});

describe('line figures', () => {
  it('uses base quantity, net amount after every discount and cost = qty x factor x unitCost', () => {
    // 2 cartons of 12, net 100 + 10 tax; cost 3 per piece
    const f = lineFigures(line('a', '2', '110', '3', { unitFactor: '12', lineTax: '10' }));
    expect(f.quantity.toString()).toBe('24');
    expect(f.revenue.toString()).toBe('100');
    expect(f.cost.toString()).toBe('72');
  });

  it('credit notes subtract', () => {
    const f = lineFigures(line('a', '1', '10', '4', { kind: 'CUSTOMER_CREDIT_NOTE' }));
    expect(f.quantity.toString()).toBe('-1');
    expect(f.revenue.toString()).toBe('-10');
    expect(f.cost.toString()).toBe('-4');
  });

  it('margin is null without revenue', () => {
    expect(marginPct('0', '0')).toBeNull();
    expect(marginPct('200', '50')).toBe('25.00');
    expect(marginPct('3', '1')).toBe('33.33');
  });
});

const LINES: SaleLine[] = [
  line('a', '10', '100', '6'),
  line('a', '2', '20', '6', { kind: 'CUSTOMER_CREDIT_NOTE' }),
  line('b', '5', '150', '20'),
  line('c', '3', '30.5', '12.3333'),
  line(null, '1', '999', '0', { product: null }), // service line: not a product
];

describe('top products', () => {
  it('nets credit notes and sorts by revenue', () => {
    const rows = topProducts(LINES, 10);
    expect(rows.map((r) => [r.sku, r.quantity, r.revenue])).toEqual([
      ['B-1', '5', '150.00'],
      ['A-1', '8', '80.00'],
      ['C-1', '3', '30.50'],
    ]);
    expect(topProducts(LINES, 1)).toHaveLength(1);
  });

  it('drops products fully credited', () => {
    const rows = topProducts(
      [line('a', '1', '10', '1'), line('a', '1', '10', '1', { kind: 'CUSTOMER_CREDIT_NOTE' })],
      10,
    );
    expect(rows).toEqual([]);
  });
});

describe('profit', () => {
  it('per product: revenue, cost, profit, margin and totals that add up', () => {
    const { rows, totals } = profitByProduct(LINES);
    expect(rows.map((r) => [r.sku, r.revenue, r.cost, r.profit, r.marginPct])).toEqual([
      ['B-1', '150.00', '100.00', '50.00', '33.33'],
      ['A-1', '80.00', '48.00', '32.00', '40.00'],
      ['C-1', '30.50', '37.00', '-6.50', '-21.31'],
    ]);
    expect(totals).toEqual({ revenue: '260.50', cost: '185.00', profit: '75.50', marginPct: '28.98' });
  });

  it('per category, products without category grouped under null', () => {
    const { rows, totals } = profitByCategory(LINES);
    expect(rows.map((r) => [r.categoryName, r.productCount, r.revenue, r.cost, r.profit])).toEqual([
      ['Fruit', 2, '230.00', '148.00', '82.00'],
      [null, 1, '30.50', '37.00', '-6.50'],
    ]);
    expect(totals.profit).toBe('75.50');
  });
});

describe('sales', () => {
  const docs = [
    { kind: 'CUSTOMER_INVOICE' as const, issueDate: '2026-11-01', total: '120', taxTotal: '20' },
    { kind: 'CUSTOMER_INVOICE' as const, issueDate: '2026-11-03', total: '60', taxTotal: '10' },
    { kind: 'CUSTOMER_CREDIT_NOTE' as const, issueDate: '2026-11-03', total: '12', taxTotal: '2' },
    { kind: 'CUSTOMER_INVOICE' as const, issueDate: '2026-12-01', total: '999', taxTotal: '0' },
  ];

  it('net sales subtract credit notes and exclude tax', () => {
    expect(netSales(docs.slice(0, 3)).toFixed(2)).toBe('140.00');
  });

  it('daily series is zero-filled and ignores documents outside the period', () => {
    const s = salesSeries(docs, { from: '2026-11-01', to: '2026-11-03' }, 'day');
    expect(s.points).toEqual([
      { period: '2026-11-01', revenue: '100.00', invoiceCount: 1 },
      { period: '2026-11-02', revenue: '0.00', invoiceCount: 0 },
      { period: '2026-11-03', revenue: '40.00', invoiceCount: 1 },
    ]);
    expect(s.total).toBe('140.00');
  });

  it('monthly series', () => {
    const s = salesSeries(docs, { from: '2026-10-15', to: '2026-12-31' }, 'month');
    expect(s.points.map((p) => [p.period, p.revenue, p.invoiceCount])).toEqual([
      ['2026-10', '0.00', 0],
      ['2026-11', '140.00', 2],
      ['2026-12', '999.00', 1],
    ]);
  });
});

describe('outstanding amounts', () => {
  it('receivables = invoices due minus credit notes due; count = invoices', () => {
    const groups = [
      { type: 'CUSTOMER_INVOICE', total: '1000', amountPaid: '250', count: 3 },
      { type: 'CUSTOMER_CREDIT_NOTE', total: '100', amountPaid: '0', count: 1 },
      { type: 'SUPPLIER_BILL', total: '500', amountPaid: '0', count: 2 },
    ];
    expect(outstanding(groups, ['CUSTOMER_INVOICE'], ['CUSTOMER_CREDIT_NOTE'])).toEqual({
      amount: '650.00',
      count: 3,
    });
    expect(outstanding(groups, ['SUPPLIER_BILL'])).toEqual({ amount: '500.00', count: 2 });
    expect(outstanding([], ['SUPPLIER_BILL'])).toEqual({ amount: '0.00', count: 0 });
  });
});
