import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { SalesOrdersService } from './sales-orders.service';

const D = (v: string | number) => new Prisma.Decimal(v);

const userWith = (...perms: PermissionCode[]): RequestUser => ({
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test',
  roles: [],
  permissions: new Set<PermissionCode>(['sales.order.read', 'sales.order.write', 'sales.order.confirm', ...perms]),
});

interface Setup {
  status?: string;
  creditLimit?: number | null;
  /** open invoices total - paid */
  invoiced?: number;
  onHand?: number;
  /** quantity still to deliver on another confirmed order */
  reserved?: number;
  allowNegativeStock?: boolean;
}

/**
 * One quotation: 2 x CTN (24 PCS each) at 60.00, tax 19 %, unit cost 2.00 / PCS
 * -> net 120.00, tax 22.80, total 142.80; needs 48 PCS.
 */
function setup(s: Setup = {}) {
  const order: any = {
    id: 'so-1',
    number: 'QUO-2026-00001',
    quotationNo: 'QUO-2026-00001',
    customerId: 'c-1',
    warehouseId: 'w-1',
    status: s.status ?? 'QUOTATION',
    orderDate: new Date('2026-11-23'),
    validUntil: null,
    discountType: null,
    discountValue: D(0),
    subtotal: D(120),
    discountTotal: D(0),
    taxTotal: D('22.80'),
    total: D('142.80'),
    notes: null,
    confirmedAt: null,
    creditOverride: false,
    createdById: 'u',
    createdAt: new Date(),
    updatedAt: new Date(),
    customer: {
      id: 'c-1',
      code: 'C1',
      name: 'Customer',
      isActive: true,
      creditLimit: s.creditLimit === undefined || s.creditLimit === null ? null : D(s.creditLimit),
      email: null,
      phone: null,
      address: null,
      taxId: null,
    },
    warehouse: { id: 'w-1', code: 'MAIN', name: 'Main' },
    createdBy: { id: 'u', fullName: 'Test' },
    deliveries: [],
    lines: [
      {
        id: 'l-1',
        lineNo: 1,
        productId: 'p-1',
        unitId: 'ctn',
        unitFactor: D(24),
        quantity: D(2),
        unitPrice: D(60),
        discountPct: D(0),
        taxRate: D(19),
        lineTotal: D('142.80'),
        deliveredQty: D(0),
        unitCost: D(2),
        product: { id: 'p-1', sku: 'SKU1', name: 'Oil' },
        unit: { id: 'ctn', code: 'CTN', name: 'Carton' },
      },
    ],
  };
  const updates: any[] = [];
  const audits: string[] = [];
  const tx = {
    $queryRaw: async () => [],
    salesOrder: {
      findUnique: async () => order,
      update: async ({ data }: any) => {
        updates.push(data);
        Object.assign(order, data);
        return order;
      },
    },
    companySettings: { findUnique: async () => ({ allowNegativeStock: s.allowNegativeStock ?? false }) },
    stockBalance: {
      findMany: async () => (s.onHand === undefined ? [] : [{ productId: 'p-1', quantity: D(s.onHand) }]),
    },
    salesOrderLine: {
      findMany: async () =>
        s.reserved
          ? [{ productId: 'p-1', quantity: D(s.reserved), deliveredQty: D(0), unitFactor: D(1) }]
          : [],
    },
    product: { findMany: async () => [{ id: 'p-1', baseUnit: { code: 'PCS' } }] },
    invoice: {
      groupBy: async () =>
        s.invoiced
          ? [{ customerId: 'c-1', type: 'CUSTOMER_INVOICE', _sum: { total: D(s.invoiced), amountPaid: D(0) } }]
          : [],
      count: async () => 0,
    },
  };
  const prisma = { ...tx, $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) };
  const audit = { log: async (_u: unknown, _e: string, action: string) => void audits.push(action) };
  const sequences = { next: async (type: string) => (type === 'SALES_ORDER' ? 'SO-2026-00001' : 'QUO-2026-00002') };
  const service = new SalesOrdersService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    sequences as unknown as SequenceService,
    {} as PdfService,
  );
  return { service, order, updates, audits };
}

async function confirmError(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as ConflictException;
  }
  throw new Error('expected an error');
}

describe('SalesOrdersService.confirm — stock check', () => {
  it('refuses when the warehouse has less than the base quantity needed', async () => {
    const { service, updates } = setup({ onHand: 47 });
    const e = await confirmError(service.confirm('so-1', {}, userWith()));
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse()).toMatchObject({
      code: 'INSUFFICIENT_STOCK',
      shortages: [{ productId: 'p-1', required: '48', available: '47', unitCode: 'PCS' }],
    });
    expect(updates).toHaveLength(0);
  });

  it('counts what other open orders still have to deliver', async () => {
    const { service } = setup({ onHand: 50, reserved: 5 });
    const e = await confirmError(service.confirm('so-1', {}, userWith()));
    expect(e.getResponse()).toMatchObject({ code: 'INSUFFICIENT_STOCK', shortages: [{ available: '45' }] });
  });

  it('skips the check when negative stock is allowed', async () => {
    const { service, order } = setup({ onHand: 0, allowNegativeStock: true });
    await service.confirm('so-1', {}, userWith());
    expect(order.status).toBe('CONFIRMED');
  });
});

describe('SalesOrdersService.confirm — credit limit', () => {
  it('refuses balance + total above the limit with the details', async () => {
    const { service, updates } = setup({ onHand: 100, creditLimit: 500, invoiced: 400 });
    const e = await confirmError(service.confirm('so-1', {}, userWith()));
    expect(e.getResponse()).toMatchObject({
      code: 'CREDIT_LIMIT_EXCEEDED',
      canOverride: false,
      credit: { creditLimit: '500.00', balance: '400.00', orderTotal: '142.80', projected: '542.80', excess: '42.80' },
    });
    expect(updates).toHaveLength(0);
  });

  it('override without sales.credit.override is forbidden', async () => {
    const { service } = setup({ onHand: 100, creditLimit: 500, invoiced: 400 });
    await expect(service.confirm('so-1', { override: true }, userWith())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('override with the permission confirms and flags creditOverride', async () => {
    const { service, order, audits } = setup({ onHand: 100, creditLimit: 500, invoiced: 400 });
    const res = await service.confirm('so-1', { override: true }, userWith('sales.credit.override'));
    expect(order.creditOverride).toBe(true);
    expect(res.status).toBe('CONFIRMED');
    expect(res.number).toBe('SO-2026-00001');
    expect(res.quotationNo).toBe('QUO-2026-00001');
    expect(audits).toEqual(['confirm']);
  });

  it('confirms within the limit: SO number, confirmedAt, no override', async () => {
    const { service, updates } = setup({ onHand: 48, creditLimit: 1000, invoiced: 400 });
    await service.confirm('so-1', {}, userWith());
    expect(updates[0]).toMatchObject({ status: 'CONFIRMED', number: 'SO-2026-00001', creditOverride: false });
    expect(updates[0].confirmedAt).toBeInstanceOf(Date);
  });
});

describe('SalesOrdersService — transitions', () => {
  it('a confirmed order cannot be confirmed again nor edited', async () => {
    const { service } = setup({ status: 'CONFIRMED', onHand: 100 });
    await expect(service.confirm('so-1', {}, userWith())).rejects.toBeInstanceOf(ConflictException);
    await expect(service.update('so-1', { notes: 'x' }, userWith())).rejects.toBeInstanceOf(ConflictException);
  });

  it('cancels a confirmed order without delivery, not a delivered one', async () => {
    const a = setup({ status: 'CONFIRMED' });
    expect((await a.service.cancel('so-1', userWith())).status).toBe('CANCELLED');
    expect(a.audits).toEqual(['cancel']);

    const b = setup({ status: 'CONFIRMED' });
    b.order.lines[0].deliveredQty = D(1);
    await expect(b.service.cancel('so-1', userWith())).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('SalesOrdersService.findOne — margin masking', () => {
  it('returns line and total margins with inventory.cost.view', async () => {
    const { service } = setup();
    const d = await service.findOne('so-1', userWith('inventory.cost.view'));
    expect(d.lines[0]).toMatchObject({ unitCost: '2', lineCost: '96.00', margin: '24.00', marginPercent: '20.00' });
    expect(d).toMatchObject({ netTotal: '120.00', costTotal: '96.00', marginTotal: '24.00', marginPercent: '20.00' });
  });

  it('hides every cost / margin field without it', async () => {
    const { service } = setup();
    const d = await service.findOne('so-1', userWith());
    expect(d.lines[0]).not.toHaveProperty('unitCost');
    expect(d.lines[0]).not.toHaveProperty('margin');
    expect(d.lines[0]).not.toHaveProperty('lineCost');
    expect(d.lines[0]).not.toHaveProperty('marginPercent');
    expect(d).not.toHaveProperty('costTotal');
    expect(d).not.toHaveProperty('marginTotal');
    expect(d).not.toHaveProperty('marginPercent');
    expect(d.netTotal).toBe('120.00');
  });
});
