import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PermissionCode } from '@erp/shared';
import { PERMISSIONS_KEY } from '../../common/decorators/require-permissions.decorator';
import { DashboardController } from './dashboard.controller';
import { assertCostView, DashboardService } from './dashboard.service';

const dec = (v: string) => new Prisma.Decimal(v);

function prismaMock() {
  return {
    companySettings: { findUnique: jest.fn().mockResolvedValue({ currency: 'EUR' }) },
    invoice: {
      findMany: jest.fn().mockResolvedValue([
        { type: 'CUSTOMER_INVOICE', issueDate: new Date('2026-11-24T00:00:00Z'), total: dec('120'), taxTotal: dec('20') },
        { type: 'CUSTOMER_INVOICE', issueDate: new Date('2026-11-02T00:00:00Z'), total: dec('60'), taxTotal: dec('10') },
      ]),
      groupBy: jest.fn().mockResolvedValue([
        { type: 'CUSTOMER_INVOICE', _sum: { total: dec('180'), amountPaid: dec('30') }, _count: { _all: 2 } },
      ]),
    },
    invoiceLine: {
      findMany: jest.fn().mockResolvedValue([
        {
          productId: 'p1',
          quantity: dec('2'),
          unitFactor: dec('1'),
          unitCost: dec('30'),
          lineTotal: dec('120'),
          lineTax: dec('20'),
          invoice: { type: 'CUSTOMER_INVOICE' },
          product: { sku: 'P-1', name: 'Pen', baseUnit: { code: 'PCS' }, category: null },
        },
      ]),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
}

class TestService extends DashboardService {
  protected now() {
    return new Date(2026, 10, 24, 10, 0);
  }
}

const userWith = (...codes: PermissionCode[]) => ({ permissions: new Set<PermissionCode>(codes) });

describe('DashboardService — cost masking and permissions', () => {
  let prisma: ReturnType<typeof prismaMock>;
  let service: DashboardService;
  beforeEach(() => {
    prisma = prismaMock();
    service = new TestService(prisma as never);
  });

  it('profit reports are refused without inventory.cost.view, before any query', async () => {
    const user = userWith('dashboard.reports.view');
    expect(() => assertCostView(user)).toThrow(ForbiddenException);
    await expect(service.profitByProduct({}, user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.profitByCategory({}, user)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.invoiceLine.findMany).not.toHaveBeenCalled();
  });

  it('profit reports work with inventory.cost.view', async () => {
    const r = await service.profitByProduct({}, userWith('dashboard.reports.view', 'inventory.cost.view'));
    expect(r.period).toEqual({ from: '2026-11-01', to: '2026-11-24' });
    expect(r.rows[0]).toMatchObject({ sku: 'P-1', revenue: '100.00', cost: '60.00', profit: '40.00', marginPct: '40.00' });
  });

  it('top products never expose a cost', async () => {
    const r = await service.topProducts({});
    expect(r.rows).toHaveLength(1);
    for (const row of r.rows) {
      expect(Object.keys(row)).not.toEqual(expect.arrayContaining(['cost']));
      expect(row).not.toHaveProperty('cost');
      expect(row).not.toHaveProperty('profit');
    }
  });

  it('controller declares inventory.cost.view on profit routes and exports', () => {
    const perms = (name: keyof DashboardController) =>
      Reflect.getMetadata(PERMISSIONS_KEY, DashboardController.prototype[name]) as string[];
    for (const name of [
      'profitByProduct',
      'profitByProductExport',
      'profitByCategory',
      'profitByCategoryExport',
    ] as const) {
      expect(perms(name)).toEqual(['dashboard.reports.view', 'inventory.cost.view']);
    }
    expect(perms('topProducts')).toEqual(['dashboard.reports.view']);
    expect(perms('getSummary')).toEqual(['dashboard.summary.view']);
  });

  it('summary only returns the figures the user may see', async () => {
    const none = await service.summary(userWith('dashboard.summary.view'));
    expect(none).toEqual({ currency: 'EUR', today: '2026-11-24' });

    const sales = await service.summary(userWith('dashboard.summary.view', 'invoicing.invoice.read'));
    expect(sales.salesToday).toBe('100.00');
    expect(sales.salesMonth).toBe('150.00');
    expect(sales.salesByDay).toHaveLength(24);
    expect(sales.salesByDay?.[23]).toEqual({ period: '2026-11-24', revenue: '100.00', invoiceCount: 1 });
    expect(sales.receivables).toEqual({ amount: '150.00', count: 2 });
    expect(sales).not.toHaveProperty('payables');
    expect(sales).not.toHaveProperty('lowStock');

    const all = await service.summary(
      userWith('dashboard.summary.view', 'invoicing.invoice.read', 'invoicing.bill.read', 'inventory.stock.read'),
    );
    expect(all.payables).toBeDefined();
    expect(all.lowStock).toEqual({ count: 0, items: [] });
  });
});
