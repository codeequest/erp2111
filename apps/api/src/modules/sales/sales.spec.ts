import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestUser } from '../../common/types/request-user';
import { creditCheck, lineAmounts, lineMargin, orderTotals, shortage } from './sales-math';
import { SalesOrdersService } from './sales-orders.service';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('sales math', () => {
  it('computes a line: discount, then tax on the net, each rounded', () => {
    const a = lineAmounts({ quantity: '1', unitPrice: '222', discountPct: '5', taxRate: '19' });
    expect(a.gross.toFixed(2)).toBe('222.00');
    expect(a.discount.toFixed(2)).toBe('11.10');
    expect(a.net.toFixed(2)).toBe('210.90');
    expect(a.tax.toFixed(2)).toBe('40.07'); // 40.071
    expect(a.total.toFixed(2)).toBe('250.97');
  });

  it('order totals are the sums of the rounded lines', () => {
    const lines = [
      lineAmounts({ quantity: '3', unitPrice: '0.335', discountPct: '0', taxRate: '19' }),
      lineAmounts({ quantity: '3', unitPrice: '0.335', discountPct: '0', taxRate: '19' }),
    ];
    const t = orderTotals(lines);
    expect(t.subtotal.toFixed(2)).toBe('2.02'); // 1.01 + 1.01, not round(2.01)
    expect(t.taxTotal.toFixed(2)).toBe('0.38');
    expect(t.total.toFixed(2)).toBe('2.40');
  });

  it('margin uses the cost of the base units in the line', () => {
    const m = lineMargin(D('210.90'), '1', '12', '12.25');
    expect(m.cost.toFixed(2)).toBe('147.00');
    expect(m.margin.toFixed(2)).toBe('63.90');
    expect(m.marginPct?.toFixed(1)).toBe('30.3');
    expect(lineMargin(D(0), '1', '1', '5').marginPct).toBeNull();
  });

  it('shortage is never negative', () => {
    expect(shortage(D(24), D(18)).toString()).toBe('6');
    expect(shortage(D(5), D(10)).toString()).toBe('0');
  });

  it('credit check: no limit always passes; exposure above the limit fails', () => {
    expect(creditCheck(null, D(1e6), D(0), D(1)).ok).toBe(true);
    const c = creditCheck(D(500), D(0), D('287.11'), D('264.18'));
    expect(c.ok).toBe(false);
    expect(c.excess?.toFixed(2)).toBe('51.29');
    expect(creditCheck(D(500), D(100), D(100), D(300)).ok).toBe(true); // exactly at the limit
  });
});

describe('SalesOrdersService.confirm', () => {
  const user = (perms: string[]): RequestUser => ({
    id: 'u1',
    email: 'a@b.c',
    fullName: 'Seller',
    roles: [],
    permissions: new Set(perms) as RequestUser['permissions'],
  });

  /** A fake transaction: one quotation (1 line of 10 PCS, total 100) for a customer. */
  function setup(opts: { onHand: string; limit: string | null; allowNegative?: boolean }) {
    const update = jest.fn();
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray) => {
        const sql = strings.join('?');
        if (sql.includes('FROM sales_orders WHERE id')) return [{ id: 'o1' }];
        if (sql.includes('FROM stock_balances')) return [{ quantity: opts.onHand }];
        return []; // no reservations, no invoices, no payments, no open orders
      }),
      $executeRaw: jest.fn(),
      salesOrder: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'o1',
          number: 'QUO-2026-00001',
          status: 'QUOTATION',
          customerId: 'c1',
          warehouseId: 'w1',
          total: D(100),
        }),
        update,
      },
      salesOrderLine: {
        findMany: jest.fn().mockResolvedValue([
          {
            productId: 'p1',
            quantity: D(10),
            unitFactor: D(1),
            product: { sku: 'P1', name: 'Product', baseUnit: { code: 'PCS' } },
          },
        ]),
      },
      customer: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'c1',
          name: 'Customer',
          isActive: true,
          creditLimit: opts.limit === null ? null : D(opts.limit),
        }),
      },
      companySettings: {
        findUnique: jest.fn().mockResolvedValue({ allowNegativeStock: !!opts.allowNegative }),
      },
      auditLog: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)) };
    const sequences = { next: jest.fn().mockResolvedValue('SO-2026-00001') };
    const audit = { log: jest.fn() };
    const service = new SalesOrdersService(
      prisma as never,
      audit as never,
      sequences as never,
      {} as never,
    );
    jest.spyOn(service, 'findOne').mockResolvedValue({} as never);
    return { service, update, sequences, audit };
  }

  it('confirms when stock and credit are fine, keeping the quotation number', async () => {
    const { service, update, sequences } = setup({ onHand: '10', limit: '1000' });
    await service.confirm('o1', {}, user(['sales.order.confirm']));
    expect(sequences.next).toHaveBeenCalledWith('SALES_ORDER', expect.anything());
    expect(update.mock.calls[0][0].data).toMatchObject({
      number: 'SO-2026-00001',
      quotationNo: 'QUO-2026-00001',
      status: 'CONFIRMED',
      creditOverride: false,
    });
  });

  it('refuses when stock is short', async () => {
    const { service, update } = setup({ onHand: '9', limit: null });
    const err = await service.confirm('o1', {}, user(['sales.order.confirm'])).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse()).toMatchObject({ code: 'STOCK_SHORTAGE' });
    expect(err.getResponse().check.stock.lines[0].shortage).toBe('1');
    expect(update).not.toHaveBeenCalled();
  });

  it('allows a shortage when the company allows negative stock', async () => {
    const { service, update } = setup({ onHand: '0', limit: null, allowNegative: true });
    await service.confirm('o1', {}, user(['sales.order.confirm']));
    expect(update).toHaveBeenCalled();
  });

  it('refuses above the credit limit unless overridden with the permission', async () => {
    const a = setup({ onHand: '10', limit: '50' });
    const err = await a.service.confirm('o1', {}, user(['sales.order.confirm'])).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'CREDIT_LIMIT' });

    const b = setup({ onHand: '10', limit: '50' });
    await expect(
      b.service.confirm('o1', { overrideCredit: true }, user(['sales.order.confirm'])),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const c = setup({ onHand: '10', limit: '50' });
    await c.service.confirm(
      'o1',
      { overrideCredit: true },
      user(['sales.order.confirm', 'sales.credit.override']),
    );
    expect(c.update.mock.calls[0][0].data.creditOverride).toBe(true);
  });
});
