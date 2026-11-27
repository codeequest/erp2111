import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { assertNotFuture, parseDate, PaymentsService } from './payments.service';

const D = (v: string | number) => new Prisma.Decimal(v);
const user: RequestUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test',
  roles: [],
  permissions: new Set<PermissionCode>(['invoicing.payment.read', 'invoicing.payment.record']),
};
const C1 = '11111111-1111-1111-1111-111111111111';

/** In-memory stand-in for the Prisma calls of PaymentsService.create / findOne. */
function setup() {
  const invoices: any[] = [
    { id: 'i-old', number: 'INV-1', type: 'CUSTOMER_INVOICE', status: 'POSTED', customerId: C1, supplierId: null,
      total: D(100), amountPaid: D(0), issueDate: new Date('2026-01-01'), dueDate: new Date('2026-01-31'), currency: 'EUR', creditNotes: [] },
    { id: 'i-new', number: 'INV-2', type: 'CUSTOMER_INVOICE', status: 'PARTIALLY_PAID', customerId: C1, supplierId: null,
      total: D(200), amountPaid: D(50), issueDate: new Date('2026-02-01'), dueDate: null, currency: 'EUR', creditNotes: [{ total: D(30) }] },
  ];
  const payments: any[] = [];
  const audits: any[] = [];
  const db: any = {
    customer: { findUnique: async () => ({ id: C1, code: 'C1', name: 'Cust', isActive: true }) },
    $queryRaw: async () => [],
    invoice: {
      findMany: async ({ where }: any) => invoices.filter((i) => where.id.in.includes(i.id)),
      update: async ({ where, data }: any) => Object.assign(invoices.find((i) => i.id === where.id), data),
    },
    payment: {
      create: async ({ data }: any) => {
        const p = { ...data, id: `p-${payments.length + 1}`, createdAt: new Date(), allocations: data.allocations.create };
        payments.push(p);
        return p;
      },
      findUnique: async ({ where }: any) => {
        const p = payments.find((x) => x.id === where.id);
        return p && {
          ...p,
          customer: { id: C1, code: 'C1', name: 'Cust' },
          supplier: null,
          createdBy: { id: user.id, fullName: 'Test' },
          allocations: p.allocations.map((a: any) => ({ ...a, invoice: invoices.find((i) => i.id === a.invoiceId) })),
        };
      },
    },
    companySettings: { findUnique: async () => ({ currency: 'EUR' }) },
    auditLog: { create: async ({ data }: any) => audits.push(data) },
  };
  db.$transaction = async (fn: any) => fn(db);
  const sequence = { next: jest.fn(async () => 'RCPT-2026-00001') } as unknown as SequenceService;
  const service = new PaymentsService(db as PrismaService, new AuditService(db as PrismaService), sequence, {} as PdfService);
  return { service, invoices, payments, audits };
}

const base = { direction: 'IN' as const, partnerId: C1, method: 'CHEQUE' as const, paidAt: '2026-03-01', reference: '1234' };

describe('PaymentsService.create', () => {
  it('splits a payment over two invoices, updates amountPaid / statuses and keeps the advance', async () => {
    const { service, invoices, audits } = setup();
    const p = await service.create(
      { ...base, amount: '200', allocations: [{ documentId: 'i-old', amount: '100' }, { documentId: 'i-new', amount: '60' }] },
      user,
    );
    expect(p.number).toBe('RCPT-2026-00001');
    expect([p.amount, p.allocated, p.unallocated]).toEqual(['200.00', '160.00', '40.00']);
    expect(invoices[0]).toMatchObject({ status: 'PAID' });
    expect(invoices[0].amountPaid.toFixed(2)).toBe('100.00');
    expect(invoices[1]).toMatchObject({ status: 'PARTIALLY_PAID' });
    expect(invoices[1].amountPaid.toFixed(2)).toBe('110.00');
    expect(p.allocations.map((a) => a.number)).toEqual(['INV-1', 'INV-2']);
    expect(audits.map((a) => `${a.entity}:${a.action}`)).toEqual(['Invoice:payment', 'Invoice:payment', 'Payment:create']);
  });

  it('pays an invoice in full when its credit note covers the rest', async () => {
    const { service, invoices } = setup();
    await service.create({ ...base, amount: '120', allocations: [{ documentId: 'i-new', amount: '120' }] }, user);
    expect(invoices[1].status).toBe('PAID'); // 200 − 50 paid − 30 credited = 120
  });

  it('refuses an over-allocation with 409 and writes nothing', async () => {
    const { service, invoices, payments } = setup();
    await expect(
      service.create({ ...base, amount: '500', allocations: [{ documentId: 'i-new', amount: '121' }] }, user),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.create({ ...base, amount: '50', allocations: [{ documentId: 'i-old', amount: '60' }] }, user),
    ).rejects.toMatchObject({ response: { code: 'ALLOCATIONS_EXCEED_AMOUNT' } });
    expect(payments).toHaveLength(0);
    expect(invoices[0].status).toBe('POSTED');
  });
});

describe('PaymentsService dates', () => {
  it('parseDate returns UTC midnight for a real day and a 400 otherwise (never an Invalid Date)', () => {
    expect(parseDate('2026-03-01').toISOString()).toBe('2026-03-01T00:00:00.000Z');
    for (const bad of ['2026-13-45', '2026-02-30', '2026-99-99', 'x']) {
      expect(() => parseDate(bad, 'paidAt')).toThrow(BadRequestException);
    }
  });

  it('create refuses an impossible paidAt with 400 and writes nothing', async () => {
    const { service, payments, audits } = setup();
    await expect(service.create({ ...base, paidAt: '2026-02-30', amount: '10' }, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(payments).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('refuses a future paidAt (one day of tolerance for local time) and writes nothing', async () => {
    const now = new Date('2026-11-27T23:30:00.000Z');
    expect(() => assertNotFuture(parseDate('2026-11-27'), now)).not.toThrow();
    expect(() => assertNotFuture(parseDate('2026-11-28'), now)).not.toThrow();
    expect(() => assertNotFuture(parseDate('2026-11-29'), now)).toThrow(BadRequestException);
    const { service, payments, audits } = setup();
    await expect(service.create({ ...base, paidAt: '2099-01-01', amount: '10' }, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(payments).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('statement refuses dateFrom after dateTo with 400', async () => {
    const { service } = setup();
    const q = { partnerType: 'customer' as const, partnerId: C1, dateFrom: '2026-06-01', dateTo: '2026-05-31' };
    const err = await service.statement(q).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getStatus()).toBe(400);
  });

  it('list and aging refuse an invalid date with 400', async () => {
    const { service } = setup();
    await expect(service.findAll({ dateFrom: '2026-99-99', sort: 'createdAt', order: 'desc', page: 1, pageSize: 25 }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.aging({ partnerType: 'customer', asOf: '2026-13-40' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
