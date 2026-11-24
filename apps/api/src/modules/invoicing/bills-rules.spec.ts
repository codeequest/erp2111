import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { billActionError, billAllowedActions, billDueDate, resolveBillLine } from './bills-rules';
import { BillsService } from './bills.service';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('bill status rules', () => {
  it('only drafts can be edited or posted: a posted bill is immutable', () => {
    expect(billActionError('DRAFT', 'edit')).toBeNull();
    expect(billActionError('DRAFT', 'post')).toBeNull();
    for (const s of ['POSTED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const) {
      expect(billActionError(s, 'edit')).toMatch(/Only draft/);
      expect(billActionError(s, 'post')).toMatch(/Only draft/);
    }
  });

  it('cancel: draft or posted without payment', () => {
    expect(billActionError('DRAFT', 'cancel')).toBeNull();
    expect(billActionError('POSTED', 'cancel', '0')).toBeNull();
    expect(billActionError('POSTED', 'cancel', '10')).toMatch(/payment/);
    expect(billActionError('PARTIALLY_PAID', 'cancel', '10')).not.toBeNull();
    expect(billActionError('CANCELLED', 'cancel')).not.toBeNull();
    expect(billAllowedActions('POSTED', '0')).toEqual({ canEdit: false, canPost: false, canCancel: true });
  });

  it('due date = issue date + supplier payment term', () => {
    const d = billDueDate(new Date('2026-11-24T00:00:00Z'), 30);
    expect(d.toISOString().slice(0, 10)).toBe('2026-12-24');
    expect(billDueDate(new Date('2026-11-24T00:00:00Z'), 0).toISOString().slice(0, 10)).toBe('2026-11-24');
  });
});

describe('resolveBillLine', () => {
  const ctx = {
    purchaseOrderId: 'po1',
    poLines: new Map([
      [
        'pl1',
        {
          id: 'pl1',
          purchaseOrderId: 'po1',
          productId: 'p1',
          productName: 'Water',
          unitFactor: '12',
          unitPrice: '24',
          discountPct: '10',
          taxRate: '19',
        },
      ],
    ]),
    products: new Map([['p2', { id: 'p2', name: 'Soap', purchasePrice: '3', taxRateId: 't7' }]]),
    taxRates: new Map([
      ['t7', '7'],
      ['t19', '19'],
    ]),
  };

  it('copies product, price, discount, tax and factor from the PO line', () => {
    const l = resolveBillLine({ purchaseOrderLineId: 'pl1', quantity: '4' }, ctx, 0);
    expect(l).toMatchObject({ productId: 'p1', description: 'Water', purchaseOrderLineId: 'pl1' });
    expect(l.unitPrice.toString()).toBe('24');
    expect(l.discountPct.toString()).toBe('10');
    expect(l.taxRate.toString()).toBe('19');
    expect(l.unitFactor.toString()).toBe('12');
    expect(l.unitCost.toString()).toBe('1.8');
  });

  it('refuses a PO line of another PO', () => {
    expect(() => resolveBillLine({ purchaseOrderLineId: 'pl1', quantity: '1' }, { ...ctx, purchaseOrderId: 'po2' }, 0)).toThrow(
      /does not belong/,
    );
  });

  it('manual lines: product defaults or free text with a required price', () => {
    const p = resolveBillLine({ productId: 'p2', quantity: '2' }, ctx, 0);
    expect(p.unitPrice.toString()).toBe('3');
    expect(p.taxRate.toString()).toBe('7');
    const free = resolveBillLine({ description: 'Freight', quantity: '1', unitPrice: '15', taxRateId: 't19' }, ctx, 1);
    expect(free.taxRate.toString()).toBe('19');
    expect(free.productId).toBeNull();
    expect(() => resolveBillLine({ description: 'Freight', quantity: '1' }, ctx, 0)).toThrow(/unit price/);
    expect(() => resolveBillLine({ quantity: '1', unitPrice: '2' }, ctx, 0)).toThrow(/description/);
    expect(() => resolveBillLine({ description: 'x', quantity: '0', unitPrice: '2' }, ctx, 0)).toThrow(/greater than 0/);
    expect(() => resolveBillLine({ description: 'x', quantity: '1', unitPrice: '2', taxRateId: 'zz' }, ctx, 0)).toThrow(
      /tax rate/,
    );
  });
});

describe('BillsService on a posted bill', () => {
  function service(status: string, amountPaid = '0', allocations = 0) {
    const bill = {
      id: 'b1',
      type: 'SUPPLIER_BILL',
      status,
      number: 'BILL-2026-00001',
      amountPaid: D(amountPaid),
      supplierId: 's1',
      lines: [],
    };
    const tx: any = {
      $queryRaw: jest.fn(async () => []),
      invoice: { findUnique: async () => bill, update: jest.fn(async () => bill) },
      invoiceLine: { deleteMany: jest.fn(), createMany: jest.fn() },
      paymentAllocation: { count: async () => allocations },
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const audit: any = { log: jest.fn() };
    const sequences: any = { next: jest.fn() };
    const s = new BillsService(prisma, audit, sequences);
    jest.spyOn(s, 'get').mockResolvedValue({ id: 'b1' } as any);
    return { s, tx, sequences };
  }
  const user: any = { id: 'u1' };

  it('refuses any change (409) and writes nothing', async () => {
    const { s, tx } = service('POSTED');
    await expect(s.update('b1', { notes: 'x' } as any, user)).rejects.toBeInstanceOf(ConflictException);
    await expect(s.post('b1', user)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.invoice.update).not.toHaveBeenCalled();
    expect(tx.invoiceLine.deleteMany).not.toHaveBeenCalled();
  });

  it('cancels a posted bill without payment, refuses when a payment is allocated', async () => {
    const ok = service('POSTED');
    await ok.s.cancel('b1', user);
    expect(ok.tx.invoice.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { status: 'CANCELLED' } });

    await expect(service('POSTED', '0', 1).s.cancel('b1', user)).rejects.toBeInstanceOf(ConflictException);
    await expect(service('PARTIALLY_PAID', '50').s.cancel('b1', user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses to post a draft without lines', async () => {
    const { s, sequences } = service('DRAFT');
    await expect(s.post('b1', user)).rejects.toBeInstanceOf(BadRequestException);
    expect(sequences.next).not.toHaveBeenCalled();
  });
});
