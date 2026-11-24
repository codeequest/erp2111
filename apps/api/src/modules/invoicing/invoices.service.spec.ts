import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { InvoiceService } from './invoices.service';

const D = (v: string | number) => new Prisma.Decimal(v);

const user: RequestUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test',
  roles: [],
  permissions: new Set<PermissionCode>(['invoicing.invoice.read', 'invoicing.invoice.write', 'invoicing.invoice.post']),
};

/**
 * In-memory stand-in for the Prisma calls InvoiceService makes. Rows are plain objects;
 * `findUnique` on invoices returns them with every relation of the detail include.
 */
function fakeDb() {
  let seq = 0;
  const id = (p: string) => `${p}-${++seq}`;
  const customer = {
    id: 'c-1', code: 'C1', name: 'Customer', email: null, phone: null, address: null, taxId: null,
    paymentTermDays: 30, isActive: true,
  };
  const product = { id: 'p-1', sku: 'SKU1', name: 'Widget' };
  const order: any = {
    id: 'so-1', number: 'SO-2026-00001', customerId: 'c-1', status: 'CONFIRMED', confirmedAt: new Date(),
    orderDate: new Date('2026-11-20'), discountType: null, discountValue: D(0), subtotal: D(150), total: D('178.50'),
  };
  // 10 PCS ordered at 10.00 + 5 BOX (x12) at 10.00, tax 19 %
  const soLines: any[] = [
    { id: 'sol-1', salesOrderId: 'so-1', lineNo: 1, productId: 'p-1', unitFactor: D(1), quantity: D(10), deliveredQty: D(0),
      unitPrice: D(10), discountPct: D(0), taxRate: D(19), unitCost: D(4), product, unit: { code: 'PCS' } },
    { id: 'sol-2', salesOrderId: 'so-1', lineNo: 2, productId: 'p-1', unitFactor: D(12), quantity: D(5), deliveredQty: D(0),
      unitPrice: D(10), discountPct: D(0), taxRate: D(19), unitCost: D(4), product, unit: { code: 'BOX' } },
  ];
  const invoices: any[] = [];
  const lines: any[] = [];

  const full = (inv: any) =>
    inv && {
      ...inv,
      customer,
      salesOrder: inv.salesOrderId ? { id: order.id, number: order.number } : null,
      originalInvoice: inv.originalInvoiceId ? { id: inv.originalInvoiceId, number: invoices.find((x) => x.id === inv.originalInvoiceId).number } : null,
      customerReturn: null,
      createdBy: { id: user.id, fullName: 'Test' },
      lines: lines
        .filter((l) => l.invoiceId === inv.id)
        .sort((a, b) => a.lineNo - b.lineNo)
        .map((l) => ({ ...l, product: l.productId ? product : null, salesOrderLine: l.salesOrderLineId ? { unit: soLines.find((s) => s.id === l.salesOrderLineId).unit } : null })),
      allocations: [],
      creditNotes: invoices.filter((x) => x.originalInvoiceId === inv.id),
    };

  const db: any = {
    // Rolls the arrays back when the callback throws, like a real transaction.
    $transaction: async (fn: (tx: any) => unknown) => {
      const saved = { inv: invoices.map((i) => ({ ...i })), lines: [...lines] };
      try {
        return await fn(db);
      } catch (e) {
        invoices.splice(0, invoices.length, ...saved.inv);
        lines.splice(0, lines.length, ...saved.lines);
        throw e;
      }
    },
    $queryRaw: jest.fn(async () => []),
    invoice: {
      findUnique: async ({ where }: any) =>
        full(invoices.find((i) => (where.id ? i.id === where.id : i.customerReturnId === where.customerReturnId)) ?? null),
      findUniqueOrThrow: async ({ where }: any) => {
        const r = full(invoices.find((i) => i.id === where.id));
        if (!r) throw new Error('not found');
        return r;
      },
      create: async ({ data }: any) => {
        const row = {
          id: id('inv'), amountPaid: D(0), postedAt: null, discountType: null, discountValue: D(0),
          subtotal: D(0), discountTotal: D(0), taxTotal: D(0), total: D(0), createdAt: new Date(), updatedAt: new Date(),
          originalInvoiceId: null, customerReturnId: null, salesOrderId: null, ...data,
        };
        invoices.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = invoices.find((i) => i.id === where.id);
        Object.assign(row, data);
        return row;
      },
      aggregate: async ({ where }: any) => {
        const rows = invoices.filter(
          (i) => i.originalInvoiceId === where.originalInvoiceId && i.status !== 'CANCELLED' && (!where.id || i.id !== where.id.not),
        );
        return { _sum: { total: rows.reduce((a, r) => a.add(r.total), D(0)) } };
      },
    },
    invoiceLine: {
      createMany: async ({ data }: any) => {
        data.forEach((l: any) => lines.push({ id: id('il'), ...l }));
      },
      deleteMany: async ({ where }: any) => {
        for (let i = lines.length - 1; i >= 0; i--) if (lines[i].invoiceId === where.invoiceId) lines.splice(i, 1);
      },
      findMany: async ({ where }: any) =>
        lines
          .filter((l) => where.salesOrderLineId.in.includes(l.salesOrderLineId))
          .map((l) => ({ ...l, invoice: invoices.find((i) => i.id === l.invoiceId) }))
          .filter((l) => {
            const inv = l.invoice;
            if (inv.status === 'CANCELLED') return false;
            if (where.invoice.id && inv.id === where.invoice.id.not) return false;
            return inv.type === 'CUSTOMER_INVOICE' || (inv.type === 'CUSTOMER_CREDIT_NOTE' && inv.customerReturnId);
          }),
    },
    salesOrder: {
      findUnique: async ({ include }: any) =>
        include ? { ...order, customer, lines: soLines } : order,
    },
    salesOrderLine: {
      findMany: async ({ where }: any) => soLines.filter((l) => where.id.in.includes(l.id)),
    },
    customer: { findUnique: async () => customer },
    companySettings: { findUnique: async () => ({ currency: 'EUR', defaultTaxRate: null }) },
    product: { findMany: async () => [] },
    taxRate: { findMany: async () => [] },
  };
  return { db, soLines, invoices, lines };
}

function setup() {
  const f = fakeDb();
  const audit = { log: jest.fn(async () => undefined) } as unknown as AuditService;
  const next = jest.fn(async (type: string) => (type === 'CUSTOMER_INVOICE' ? 'INV-2026-00001' : 'CN-2026-00001'));
  const sequences = { next } as unknown as SequenceService;
  const service = new InvoiceService(f.db as PrismaService, audit, sequences, {} as PdfService);
  return { ...f, service, next, audit };
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ConflictException);
    return ((e as ConflictException).getResponse() as { code?: string }).code;
  }
  throw new Error('expected a ConflictException');
};

describe('InvoiceService — invoice from a sales order', () => {
  it('refuses when nothing is delivered', async () => {
    const { service } = setup();
    expect(await codeOf(service.create({ salesOrderId: 'so-1' }, user))).toBe('NOTHING_TO_INVOICE');
  });

  it('takes only the delivered, not yet invoiced quantities and copies the order line values', async () => {
    const { service, soLines } = setup();
    soLines[0].deliveredQty = D(6);
    soLines[1].deliveredQty = D(2);
    const inv = await service.create({ salesOrderId: 'so-1' }, user);
    expect(inv.status).toBe('DRAFT');
    expect(inv.number).toMatch(/^DRAFT-/);
    expect(inv.lines.map((l) => [l.salesOrderLineId, l.quantity, l.unitFactor, l.taxRate])).toEqual([
      ['sol-1', '6', '1', '19.00'],
      ['sol-2', '2', '12', '19.00'],
    ]);
    // 8 x 10.00 = 80.00 + 19 % = 95.20
    expect(inv.total).toBe('95.20');
    expect(inv.dueDate).not.toBeNull();

    // A second invoice gets only what the first did not take.
    soLines[0].deliveredQty = D(10);
    const second = await service.create({ salesOrderId: 'so-1' }, user);
    expect(second.lines.map((l) => [l.salesOrderLineId, l.quantity])).toEqual([['sol-1', '4']]);
    // Nothing left now.
    expect(await codeOf(service.create({ salesOrderId: 'so-1' }, user))).toBe('NOTHING_TO_INVOICE');
  });

  it('refuses a quantity above the invoiceable quantity', async () => {
    const { service, soLines } = setup();
    soLines[0].deliveredQty = D(3);
    const p = service.create({ salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'sol-1', quantity: '4' }] }, user);
    expect(await codeOf(p)).toBe('QUANTITY_EXCEEDS_INVOICEABLE');
  });

  it('frees the quantities of a cancelled invoice', async () => {
    const { service, soLines } = setup();
    soLines[0].deliveredQty = D(3);
    const inv = await service.create({ salesOrderId: 'so-1' }, user);
    await service.cancel(inv.id, user);
    const again = await service.create({ salesOrderId: 'so-1' }, user);
    expect(again.lines[0].quantity).toBe('3');
  });
});

describe('InvoiceService — posting and immutability', () => {
  async function draft() {
    const s = setup();
    s.soLines[0].deliveredQty = D(5);
    const inv = await s.service.create({ salesOrderId: 'so-1' }, user);
    return { ...s, inv };
  }

  it('assigns the final number from the sequence inside the posting transaction', async () => {
    const { service, inv, next, db } = await draft();
    expect(next).not.toHaveBeenCalled();
    const posted = await service.post(inv.id, user);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith('CUSTOMER_INVOICE', db, expect.any(Date));
    expect(posted.number).toBe('INV-2026-00001');
    expect(posted.status).toBe('POSTED');
    expect(posted.postedAt).not.toBeNull();
    expect(posted.can.edit).toBe(false);
  });

  it('refuses to modify or post again a posted invoice', async () => {
    const { service, inv, next } = await draft();
    await service.post(inv.id, user);
    expect(await codeOf(service.update(inv.id, { notes: 'x' }, user))).toBe('NOT_DRAFT');
    expect(await codeOf(service.post(inv.id, user))).toBe('NOT_DRAFT');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('cancels a posted invoice without payment, not one with payments', async () => {
    const { service, inv, invoices } = await draft();
    await service.post(inv.id, user);
    invoices[0].amountPaid = D(10);
    expect(await codeOf(service.cancel(inv.id, user))).toBe('HAS_PAYMENTS');
    invoices[0].amountPaid = D(0);
    const cancelled = await service.cancel(inv.id, user);
    expect(cancelled.status).toBe('CANCELLED');
    // The number stays: no gap in the sequence.
    expect(cancelled.number).toBe('INV-2026-00001');
  });
});

describe('InvoiceService — credit notes', () => {
  async function posted() {
    const s = setup();
    s.soLines[0].deliveredQty = D(10);
    const inv = await s.service.create({ salesOrderId: 'so-1' }, user); // 10 x 10.00 + 19 % = 119.00
    await s.service.post(inv.id, user);
    return { ...s, inv: await s.service.findOne(inv.id, user) };
  }

  it('credits the whole invoice, numbered CN only when posted', async () => {
    const { service, inv, next } = await posted();
    const cn = await service.createCreditNote(inv.id, user);
    expect(cn.type).toBe('CUSTOMER_CREDIT_NOTE');
    expect(cn.status).toBe('DRAFT');
    expect(cn.originalInvoice?.id).toBe(inv.id);
    expect(cn.total).toBe('119.00');
    const p = await service.post(cn.id, user);
    expect(p.number).toBe('CN-2026-00001');
    expect(next).toHaveBeenLastCalledWith('CUSTOMER_CREDIT_NOTE', expect.anything(), expect.any(Date));
  });

  it('caps credit notes at what is left to credit', async () => {
    const { service, inv } = await posted();
    const lineId = inv.lines[0].id;
    const first = await service.createCreditNote({ invoiceId: inv.id, lines: [{ invoiceLineId: lineId, quantity: 6 }] }, user);
    expect(first.total).toBe('71.40');
    // 6 + 5 > 10 units: 11 x 11.90 = 130.90 > 119.00 - 71.40
    const p = service.createCreditNote({ invoiceId: inv.id, lines: [{ invoiceLineId: lineId, quantity: 5 }] }, user);
    await expect(p).rejects.toBeInstanceOf(ConflictException);
    expect(await codeOf(service.createCreditNote({ invoiceId: inv.id, lines: [{ invoiceLineId: lineId, quantity: 5 }] }, user))).toBe(
      'CREDIT_EXCEEDS_REMAINING',
    );
    // Exactly the rest is accepted.
    const rest = await service.createCreditNote({ invoiceId: inv.id, lines: [{ invoiceLineId: lineId, quantity: 4 }] }, user);
    expect(rest.total).toBe('47.60');
    // Fully credited now.
    expect(await codeOf(service.createCreditNote(inv.id, user))).toBe('CREDIT_EXCEEDS_REMAINING');
  });

  it('refuses a credit note on a draft invoice', async () => {
    const s = setup();
    s.soLines[0].deliveredQty = D(1);
    const inv = await s.service.create({ salesOrderId: 'so-1' }, user);
    await expect(s.service.createCreditNote(inv.id, user)).rejects.toBeInstanceOf(ConflictException);
  });

  it('a credit note for a customer return makes the quantity invoiceable again', async () => {
    const { service, inv, soLines } = await posted();
    const cn = await service.createCreditNote(
      { invoiceId: inv.id, customerReturnId: 'ret-1', lines: [{ invoiceLineId: inv.lines[0].id, quantity: 2 }], post: true },
      user,
    );
    expect(cn.status).toBe('POSTED');
    const avail = await service.invoiceable('so-1');
    // T9 lowers deliveredQty on a return: 10 -> 8 delivered, 10 invoiced, 2 credited => 0 left
    soLines[0].deliveredQty = D(8);
    expect((await service.invoiceable('so-1')).lines[0].invoiceable).toBe('0');
    // still 10 delivered (no return booked yet) => 2 invoiceable
    expect(avail.lines[0].invoiceable).toBe('2');
  });
});
