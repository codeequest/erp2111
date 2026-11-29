/**
 * PaymentsService (T11): customer receipts (IN) and supplier payments (OUT) with their allocation
 * to invoices / bills, partner statements and aging. Contract: packages/shared/src/payments.ts.
 * Business rules live in payment-rules.ts (unit-tested).
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  Paginated,
  PaymentAgingReport,
  PaymentDetail,
  PaymentDirection,
  PaymentListItem,
  PaymentLookups,
  PaymentOpenDocument,
  PaymentPartnerOption,
  PaymentPartnerType,
  PaymentStatement,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { writeWorkbook } from '../../common/excel';
import { D } from '../../common/document-totals';
import {
  AgingQueryDto,
  CreatePaymentDto,
  ListPaymentsQueryDto,
  OpenDocumentsQueryDto,
  PartnerQueryDto,
  StatementQueryDto,
} from './payments.dto';
import {
  addAgingDocument,
  addUnapplied,
  agingAmounts,
  amountDue,
  AllocatableDocument,
  AgingAccumulator,
  BOOKED_STATUSES,
  buildStatement,
  checkAllocations,
  emptyAging,
  isAgingEmpty,
  isCalendarDate,
  PAYABLE_STATUSES,
  PaymentRuleError,
  statusAfterPayment,
  StatementMovement,
  sumAging,
} from './payment-rules';
import {
  agingSheet,
  drawStatement,
  ExportLang,
  labels,
  paymentsSheet,
  statementSheet,
  withSheetDirection,
} from './payment-exports';

type Tx = Prisma.TransactionClient;
type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
/** YYYY-MM-DD → UTC midnight; 400 on anything that is not a real calendar day (never an Invalid Date). */
export function parseDate(s: string, field = 'date'): Date {
  if (!isCalendarDate(s)) {
    throw new BadRequestException({ statusCode: 400, message: [`${field} must be a valid date YYYY-MM-DD`], error: 'Bad Request' });
  }
  return new Date(`${s}T00:00:00.000Z`);
}
const todayUtc = () => parseDate(new Date().toISOString().slice(0, 10));
/** A payment is recorded when the money is received: a future date is refused. One day of
 *  tolerance over UTC so a payment entered just after midnight local time (UTC+1) is accepted. */
export function assertNotFuture(paidAt: Date, now = new Date()): void {
  const limit = parseDate(new Date(now.getTime() + 24 * 3600 * 1000).toISOString().slice(0, 10));
  if (paidAt > limit) {
    throw new BadRequestException({ statusCode: 400, message: ['paidAt cannot be in the future'], error: 'Bad Request' });
  }
}

interface Side {
  partnerType: PaymentPartnerType;
  direction: PaymentDirection;
  docType: 'CUSTOMER_INVOICE' | 'SUPPLIER_BILL';
  creditType: 'CUSTOMER_CREDIT_NOTE' | 'SUPPLIER_CREDIT_NOTE';
  sequence: 'PAYMENT_IN' | 'PAYMENT_OUT';
  field: 'customerId' | 'supplierId';
}

const SIDES: Record<PaymentPartnerType, Side> = {
  customer: {
    partnerType: 'customer', direction: 'IN', docType: 'CUSTOMER_INVOICE', creditType: 'CUSTOMER_CREDIT_NOTE',
    sequence: 'PAYMENT_IN', field: 'customerId',
  },
  supplier: {
    partnerType: 'supplier', direction: 'OUT', docType: 'SUPPLIER_BILL', creditType: 'SUPPLIER_CREDIT_NOTE',
    sequence: 'PAYMENT_OUT', field: 'supplierId',
  },
};
const sideOfDirection = (d: PaymentDirection) => (d === 'IN' ? SIDES.customer : SIDES.supplier);

const PARTNER_SELECT = { id: true, code: true, name: true } as const;
const BOOKED = { in: [...BOOKED_STATUSES] };

const LIST_INCLUDE = {
  customer: { select: PARTNER_SELECT },
  supplier: { select: PARTNER_SELECT },
  allocations: { select: { amount: true } },
} satisfies Prisma.PaymentInclude;

const DETAIL_INCLUDE = {
  customer: { select: PARTNER_SELECT },
  supplier: { select: PARTNER_SELECT },
  createdBy: { select: { id: true, fullName: true } },
  allocations: {
    include: {
      invoice: {
        select: { id: true, number: true, type: true, issueDate: true, dueDate: true, total: true, status: true, currency: true },
      },
    },
  },
} satisfies Prisma.PaymentInclude;

type ListRow = Prisma.PaymentGetPayload<{ include: typeof LIST_INCLUDE }>;

/** Posted credit notes linked to a document (used for its amount due). */
const LINKED_CREDITS = { where: { status: BOOKED }, select: { total: true, issueDate: true } } as const;

function creditedOf(creditNotes: { total: Dec }[]): Dec {
  return creditNotes.reduce((a, c) => a.add(c.total), ZERO);
}

function ruleConflict(e: PaymentRuleError): ConflictException {
  return new ConflictException({ statusCode: 409, code: e.code, message: e.message });
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequence: SequenceService,
    private readonly pdf: PdfService,
  ) {}

  // ─── Read ─────────────────────────────────────────────────────────────────

  private listWhere(q: ListPaymentsQueryDto): Prisma.PaymentWhereInput {
    const where: Prisma.PaymentWhereInput = {};
    if (q.direction) where.direction = q.direction;
    if (q.method) where.method = q.method;
    if (q.partnerId) where.OR = [{ customerId: q.partnerId }, { supplierId: q.partnerId }];
    if (q.dateFrom || q.dateTo) {
      where.paidAt = {
        ...(q.dateFrom ? { gte: parseDate(q.dateFrom, 'dateFrom') } : {}),
        ...(q.dateTo ? { lte: parseDate(q.dateTo, 'dateTo') } : {}),
      };
    }
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      const search: Prisma.PaymentWhereInput[] = [
        { number: contains },
        { reference: contains },
        { customer: { name: contains } },
        { customer: { code: contains } },
        { supplier: { name: contains } },
        { supplier: { code: contains } },
      ];
      where.AND = [{ OR: search }];
    }
    return where;
  }

  async findAll(q: ListPaymentsQueryDto): Promise<Paginated<PaymentListItem>> {
    const where = this.listWhere(q);
    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        orderBy: [{ [q.sort]: q.order }, { number: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: LIST_INCLUDE,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { items: rows.map(toListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async exportList(q: ListPaymentsQueryDto): Promise<Buffer> {
    const rows = await this.prisma.payment.findMany({
      where: this.listWhere(q),
      orderBy: [{ [q.sort]: q.order }, { number: 'desc' }],
      take: 10_000,
      include: LIST_INCLUDE,
    });
    const lang = q.lang ?? 'en';
    return withSheetDirection(await writeWorkbook([paymentsSheet(rows.map(toListItem), lang)]), lang);
  }

  async findOne(id: string): Promise<PaymentDetail> {
    const [p, company] = await Promise.all([
      this.prisma.payment.findUnique({ where: { id }, include: DETAIL_INCLUDE }),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } }),
    ]);
    if (!p) throw new NotFoundException('Payment not found');
    return {
      ...toListItem(p),
      notes: p.notes,
      currency: p.allocations[0]?.invoice.currency ?? company?.currency ?? 'USD',
      createdBy: p.createdBy,
      allocations: p.allocations
        .map((a) => ({
          documentId: a.invoice.id,
          number: a.invoice.number,
          type: a.invoice.type as 'CUSTOMER_INVOICE' | 'SUPPLIER_BILL',
          issueDate: dateOnly(a.invoice.issueDate),
          dueDate: a.invoice.dueDate ? dateOnly(a.invoice.dueDate) : null,
          total: a.invoice.total.toFixed(2),
          status: a.invoice.status,
          amount: a.amount.toFixed(2),
        }))
        .sort((a, b) => (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate) || a.number.localeCompare(b.number)),
    };
  }

  async lookups(): Promise<PaymentLookups> {
    const company = await this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } });
    return { currency: company?.currency ?? 'USD' };
  }

  async partnerOptions(q: PartnerQueryDto): Promise<PaymentPartnerOption[]> {
    const side = SIDES[q.partnerType];
    const contains = q.search ? { contains: q.search, mode: 'insensitive' as const } : undefined;
    const where = { isActive: true, ...(contains ? { OR: [{ name: contains }, { code: contains }] } : {}) };
    const partners =
      q.partnerType === 'customer'
        ? await this.prisma.customer.findMany({ where, orderBy: { name: 'asc' }, take: 20, select: PARTNER_SELECT })
        : await this.prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, take: 20, select: PARTNER_SELECT });
    if (!partners.length) return [];
    const docs = await this.prisma.invoice.findMany({
      where: { type: side.docType, status: { in: [...PAYABLE_STATUSES] }, [side.field]: { in: partners.map((p) => p.id) } },
      select: { customerId: true, supplierId: true, total: true, amountPaid: true, creditNotes: LINKED_CREDITS },
    });
    const balances = new Map<string, { due: Dec; count: number }>();
    for (const d of docs) {
      const pid = (d[side.field] ?? '') as string;
      const due = amountDue(d.total, d.amountPaid, creditedOf(d.creditNotes));
      if (!due.gt(0)) continue;
      const b = balances.get(pid) ?? { due: ZERO, count: 0 };
      balances.set(pid, { due: b.due.add(due), count: b.count + 1 });
    }
    return partners.map((p) => ({
      ...p,
      openBalance: (balances.get(p.id)?.due ?? ZERO).toFixed(2),
      openDocuments: balances.get(p.id)?.count ?? 0,
    }));
  }

  async openDocuments(q: OpenDocumentsQueryDto): Promise<PaymentOpenDocument[]> {
    const side = SIDES[q.partnerType];
    await this.partner(this.prisma, side, q.partnerId);
    const docs = await this.prisma.invoice.findMany({
      where: { type: side.docType, status: { in: [...PAYABLE_STATUSES] }, [side.field]: q.partnerId },
      include: { creditNotes: LINKED_CREDITS },
    });
    const today = todayUtc();
    return docs
      .map((d) => {
        const credited = creditedOf(d.creditNotes);
        const due = amountDue(d.total, d.amountPaid, credited);
        return {
          id: d.id,
          number: d.number,
          type: d.type as PaymentOpenDocument['type'],
          status: d.status,
          issueDate: dateOnly(d.issueDate),
          dueDate: d.dueDate ? dateOnly(d.dueDate) : null,
          partnerRef: d.supplierRef,
          total: d.total.toFixed(2),
          amountPaid: d.amountPaid.toFixed(2),
          credited: credited.toFixed(2),
          amountDue: due.toFixed(2),
          overdue: d.dueDate != null && d.dueDate < today,
        };
      })
      .filter((d) => D(d.amountDue).gt(0))
      .sort((a, b) => (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate) || a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number));
  }

  private async partner(db: Tx | PrismaService, side: Side, id: string) {
    const p =
      side.partnerType === 'customer'
        ? await db.customer.findUnique({ where: { id } })
        : await db.supplier.findUnique({ where: { id } });
    if (!p) throw new NotFoundException(side.partnerType === 'customer' ? 'Customer not found' : 'Supplier not found');
    return p;
  }

  // ─── Record ───────────────────────────────────────────────────────────────

  async create(dto: CreatePaymentDto, user: RequestUser): Promise<PaymentDetail> {
    const side = sideOfDirection(dto.direction);
    const paidAt = dto.paidAt ? parseDate(dto.paidAt, 'paidAt') : todayUtc();
    assertNotFuture(paidAt);
    const requests = (dto.allocations ?? []).map((a) => ({ documentId: a.documentId, amount: D(a.amount) }));

    const id = await this.prisma.$transaction(async (tx) => {
      const partner = await this.partner(tx, side, dto.partnerId);
      if (!partner.isActive) {
        throw ruleConflict(new PaymentRuleError('PARTNER_INACTIVE', `${partner.name} is inactive`));
      }

      const ids = [...new Set(requests.map((r) => r.documentId))];
      const docs = new Map<string, AllocatableDocument & { credited: Dec; total: Dec; amountPaid: Dec }>();
      if (ids.length) {
        // Lock the documents so two payments cannot over-allocate the same invoice.
        await tx.$queryRaw`SELECT id FROM invoices WHERE id IN (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) FOR UPDATE`;
        const rows = await tx.invoice.findMany({ where: { id: { in: ids } }, include: { creditNotes: LINKED_CREDITS } });
        for (const r of rows) {
          docs.set(r.id, {
            id: r.id, number: r.number, type: r.type, status: r.status,
            partnerId: r[side.field], total: r.total, amountPaid: r.amountPaid, credited: creditedOf(r.creditNotes),
          });
        }
        const missing = ids.find((i) => !docs.has(i));
        if (missing) throw new NotFoundException(`Document ${missing} not found`);
      }

      let allocated: Dec;
      try {
        allocated = checkAllocations(D(dto.amount), dto.partnerId, side.docType, requests, docs);
      } catch (e) {
        if (e instanceof PaymentRuleError) throw ruleConflict(e);
        throw e;
      }

      const number = await this.sequence.next(side.sequence, tx, paidAt);
      const payment = await tx.payment.create({
        data: {
          number,
          direction: dto.direction,
          method: dto.method,
          amount: D(dto.amount),
          paidAt,
          [side.field]: dto.partnerId,
          reference: dto.reference ?? null,
          notes: dto.notes ?? null,
          createdById: user.id,
          allocations: { create: requests.map((r) => ({ invoiceId: r.documentId, amount: r.amount })) },
        },
      });

      for (const r of requests) {
        const doc = docs.get(r.documentId)!;
        const paid = doc.amountPaid.add(r.amount);
        const status = statusAfterPayment(doc.total, paid, doc.credited);
        await tx.invoice.update({ where: { id: doc.id }, data: { amountPaid: paid, status } });
        await this.audit.log(
          user,
          side.docType === 'CUSTOMER_INVOICE' ? 'Invoice' : 'SupplierBill',
          'payment',
          { status: doc.status, amountPaid: doc.amountPaid.toFixed(2) },
          { status, amountPaid: paid.toFixed(2), payment: number, allocated: r.amount.toFixed(2) },
          { entityId: doc.id, tx },
        );
      }

      await this.audit.log(
        user,
        'Payment',
        'create',
        null,
        {
          number,
          direction: dto.direction,
          method: dto.method,
          amount: D(dto.amount).toFixed(2),
          paidAt: dateOnly(paidAt),
          partnerId: dto.partnerId,
          reference: dto.reference ?? null,
          allocated: allocated.toFixed(2),
          allocations: requests.map((r) => ({ documentId: r.documentId, number: docs.get(r.documentId)!.number, amount: r.amount.toFixed(2) })),
        },
        { entityId: payment.id, tx },
      );
      return payment.id;
    });
    return this.findOne(id);
  }

  // ─── Statement ────────────────────────────────────────────────────────────

  async statement(q: StatementQueryDto): Promise<PaymentStatement> {
    const side = SIDES[q.partnerType];
    const dateTo = q.dateTo ? parseDate(q.dateTo, 'dateTo') : todayUtc();
    const dateFrom = q.dateFrom ? parseDate(q.dateFrom, 'dateFrom') : parseDate(`${dateTo.getUTCFullYear()}-01-01`);
    if (dateFrom > dateTo) {
      throw new BadRequestException({ statusCode: 400, message: ['dateFrom must be on or before dateTo'], error: 'Bad Request' });
    }
    const partner = await this.partner(this.prisma, side, q.partnerId);
    const [docs, payments, company] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { type: { in: [side.docType, side.creditType] }, status: BOOKED, [side.field]: partner.id, issueDate: { lte: dateTo } },
        select: { id: true, number: true, type: true, issueDate: true, total: true, supplierRef: true, originalInvoice: { select: { number: true } } },
      }),
      this.prisma.payment.findMany({
        where: { [side.field]: partner.id, paidAt: { lte: dateTo } },
        select: { id: true, number: true, paidAt: true, amount: true, method: true, reference: true },
      }),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } }),
    ]);
    const movements: StatementMovement[] = [
      ...docs.map((d) =>
        d.type === side.docType
          ? { date: d.issueDate, kind: 'INVOICE' as const, id: d.id, number: d.number, reference: d.supplierRef, debit: d.total, credit: ZERO }
          : { date: d.issueDate, kind: 'CREDIT_NOTE' as const, id: d.id, number: d.number, reference: d.originalInvoice?.number ?? null, debit: ZERO, credit: d.total },
      ),
      ...payments.map((p) => ({
        date: p.paidAt, kind: 'PAYMENT' as const, id: p.id, number: p.number,
        reference: p.reference ? `${p.method} ${p.reference}` : p.method, debit: ZERO, credit: p.amount,
      })),
    ];
    const s = buildStatement(movements, dateFrom, dateTo);
    return {
      partnerType: side.partnerType,
      partner: {
        id: partner.id, code: partner.code, name: partner.name,
        email: partner.email, phone: partner.phone, address: partner.address, taxId: partner.taxId,
      },
      currency: company?.currency ?? 'USD',
      dateFrom: dateOnly(dateFrom),
      dateTo: dateOnly(dateTo),
      openingBalance: s.openingBalance.toFixed(2),
      totalInvoiced: s.totalInvoiced.toFixed(2),
      totalCredited: s.totalCredited.toFixed(2),
      totalPaid: s.totalPaid.toFixed(2),
      closingBalance: s.closingBalance.toFixed(2),
      entries: s.entries,
    };
  }

  async statementPdf(q: StatementQueryDto): Promise<{ buffer: Buffer; filename: string }> {
    const s = await this.statement(q);
    const lang: ExportLang = q.lang ?? 'en';
    const L = labels(lang);
    const buffer = await this.pdf.render(`${L.statement} ${s.partner.code}`, drawStatement(s, lang), {
      labels: { page: L.page, taxId: L.taxId },
      rtl: lang === 'ar',
    });
    return { buffer, filename: `statement-${s.partner.code}-${s.dateFrom}-${s.dateTo}.pdf` };
  }

  async statementXlsx(q: StatementQueryDto): Promise<{ buffer: Buffer; filename: string }> {
    const s = await this.statement(q);
    const lang = q.lang ?? 'en';
    const buffer = await withSheetDirection(await writeWorkbook([statementSheet(s, lang)]), lang);
    return { buffer, filename: `statement-${s.partner.code}-${s.dateFrom}-${s.dateTo}.xlsx` };
  }

  // ─── Aging ────────────────────────────────────────────────────────────────

  async aging(q: AgingQueryDto): Promise<PaymentAgingReport> {
    const side = SIDES[q.partnerType];
    const asOf = q.asOf ? parseDate(q.asOf, 'asOf') : todayUtc();
    const [docs, credits, payments, company] = await Promise.all([
      // Documents booked by asOf, with what was paid / credited by asOf (status may be PAID today).
      this.prisma.invoice.findMany({
        where: { type: side.docType, status: BOOKED, issueDate: { lte: asOf } },
        select: {
          customerId: true, supplierId: true, issueDate: true, dueDate: true, total: true,
          allocations: { where: { payment: { paidAt: { lte: asOf } } }, select: { amount: true } },
          creditNotes: { where: { status: BOOKED, issueDate: { lte: asOf } }, select: { total: true } },
        },
      }),
      // Credit notes not linked to a document of this side.
      this.prisma.invoice.findMany({
        where: { type: side.creditType, status: BOOKED, issueDate: { lte: asOf }, originalInvoiceId: null },
        select: { customerId: true, supplierId: true, total: true },
      }),
      this.prisma.payment.findMany({
        where: { direction: side.direction, paidAt: { lte: asOf } },
        select: { customerId: true, supplierId: true, amount: true, allocations: { select: { amount: true } } },
      }),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } }),
    ]);

    const byPartner = new Map<string, AgingAccumulator>();
    const acc = (pid: string | null) => {
      const key = pid ?? '';
      return [key, byPartner.get(key) ?? emptyAging()] as const;
    };
    for (const d of docs) {
      const [k, a] = acc(d[side.field]);
      const paid = d.allocations.reduce((s, x) => s.add(x.amount), ZERO);
      byPartner.set(k, addAgingDocument(a, { issueDate: d.issueDate, dueDate: d.dueDate, total: d.total, paid, credited: creditedOf(d.creditNotes) }, asOf));
    }
    for (const c of credits) {
      const [k, a] = acc(c[side.field]);
      byPartner.set(k, addUnapplied(a, c.total));
    }
    for (const p of payments) {
      const free = p.amount.sub(p.allocations.reduce((s, x) => s.add(x.amount), ZERO));
      if (!free.gt(0)) continue;
      const [k, a] = acc(p[side.field]);
      byPartner.set(k, addUnapplied(a, free));
    }
    for (const [k, a] of byPartner) if (!k || isAgingEmpty(a)) byPartner.delete(k);

    const ids = [...byPartner.keys()];
    const partners =
      q.partnerType === 'customer'
        ? await this.prisma.customer.findMany({ where: { id: { in: ids } }, select: PARTNER_SELECT })
        : await this.prisma.supplier.findMany({ where: { id: { in: ids } }, select: PARTNER_SELECT });
    const rows = partners
      .map((p) => {
        const a = byPartner.get(p.id)!;
        return { partner: p, openDocuments: a.openDocuments, ...agingAmounts(a) };
      })
      .sort((a, b) => Number(b.total) - Number(a.total) || a.partner.name.localeCompare(b.partner.name));
    return {
      partnerType: side.partnerType,
      asOf: dateOnly(asOf),
      currency: company?.currency ?? 'USD',
      rows,
      totals: agingAmounts(sumAging([...byPartner.values()])),
    };
  }

  async agingXlsx(q: AgingQueryDto): Promise<{ buffer: Buffer; filename: string }> {
    const r = await this.aging(q);
    const lang = q.lang ?? 'en';
    const buffer = await withSheetDirection(await writeWorkbook([agingSheet(r, lang)]), lang);
    return { buffer, filename: `aging-${r.partnerType}-${r.asOf}.xlsx` };
  }
}

function toListItem(p: ListRow): PaymentListItem {
  const allocated = p.allocations.reduce((a, x) => a.add(x.amount), ZERO);
  const partner = p.direction === 'IN' ? p.customer : p.supplier;
  return {
    id: p.id,
    number: p.number,
    direction: p.direction,
    method: p.method,
    partner: partner ?? { id: '', code: '', name: '' },
    paidAt: dateOnly(p.paidAt),
    reference: p.reference,
    amount: p.amount.toFixed(2),
    allocated: allocated.toFixed(2),
    unallocated: p.amount.sub(allocated).toFixed(2),
    allocationCount: p.allocations.length,
    createdAt: p.createdAt.toISOString(),
  };
}
