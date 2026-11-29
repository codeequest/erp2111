/**
 * InvoiceService — customer invoices and credit notes (T10). Exported by InvoicingModule.
 *
 *   createCreditNote(
 *     source: string | CreditNoteSource,      // an invoice id = credit that whole invoice
 *     user: RequestUser,
 *     tx?: Prisma.TransactionClient,          // run inside the caller's transaction (T9 returns)
 *   ): Promise<InvoiceDetail>
 *
 *   CreditNoteSource:
 *     invoiceId?        original posted invoice (sets customer / order; ceiling = invoice total − other
 *                       active credit notes, else 409 CREDIT_EXCEEDS_REMAINING)
 *     customerId?       required without invoiceId (no ceiling then)
 *     lines?            omitted = every line of invoiceId in full. Each line is either
 *                         { invoiceLineId, quantity }  copies product, price, discount, tax, factor, cost,
 *                                                      salesOrderLineId of that original line, or
 *                         { productId?, description?, quantity, unitPrice, discountPct?, taxRate?,
 *                           unitFactor?, unitCost?, salesOrderLineId? }   explicit line (e.g. a return line:
 *                                                      quantity in units of unitFactor, default 1 = base unit)
 *     customerReturnId? link to the customer return (unique: one credit note per return)
 *     issueDate?        'YYYY-MM-DD' or Date, default today
 *     notes?
 *     post?             true = post immediately (CN-… number from SequenceService in the same transaction)
 *   The document discount of the original invoice applies (an amount becomes the equivalent %).
 *   Without `post` the credit note stays DRAFT (number DRAFT-…). Audit-logged.
 */
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  InvoiceableOrder,
  InvoiceableOrderOption,
  InvoiceConflictError,
  InvoiceCustomerOption,
  InvoiceDetail,
  InvoiceErrorCode,
  InvoiceListItem,
  InvoiceLookups,
  InvoiceProductOption,
  InvoiceStatus as SharedInvoiceStatus,
  Paginated,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { computeTotals, D, DocumentDiscount, Num, round4 } from '../../common/document-totals';
import { currentUnitCost } from '../sales/sales-rules';
import {
  CreateCreditNoteDto,
  CreateInvoiceDto,
  InvoiceLineDto,
  InvoiceSearchQueryDto,
  ListInvoicesQueryDto,
  UpdateInvoiceDto,
} from './dto/invoices.dto';
import {
  creditRemaining,
  draftNumber,
  dueDateFor,
  exceedsCredit,
  invoiceableQty,
  isOverdue,
  proratedDiscount,
  refusal,
  InvoiceAction,
  InvoiceStateContext,
} from './invoice-rules';
import { buildInvoicePdf, InvoicePdfLang } from './invoice-pdf';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const CUSTOMER_TYPES = ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] as const;

export interface CreditNoteSourceLine {
  invoiceLineId?: string;
  productId?: string | null;
  description?: string;
  quantity: Num;
  unitPrice?: Num;
  discountPct?: Num;
  taxRate?: Num;
  unitFactor?: Num;
  unitCost?: Num;
  salesOrderLineId?: string | null;
}

export interface CreditNoteSource {
  invoiceId?: string;
  customerId?: string;
  lines?: CreditNoteSourceLine[];
  customerReturnId?: string;
  issueDate?: string | Date;
  notes?: string | null;
  post?: boolean;
}

const DETAIL_INCLUDE = {
  customer: true,
  salesOrder: { select: { id: true, number: true } },
  originalInvoice: { select: { id: true, number: true } },
  customerReturn: { select: { id: true, number: true } },
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, sku: true, name: true } },
      salesOrderLine: { select: { unit: { select: { code: true } } } },
    },
  },
  allocations: { include: { payment: { select: { id: true, number: true, paidAt: true, method: true } } } },
  creditNotes: {
    select: { id: true, number: true, status: true, total: true, issueDate: true },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceWithDetail = Prisma.InvoiceGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** A line ready to be written (all values resolved server-side). */
export interface ResolvedInvoiceLine {
  productId: string | null;
  description: string;
  quantity: Dec;
  unitPrice: Dec;
  discountPct: Dec;
  taxRateId: string | null;
  taxRate: Dec;
  unitFactor: Dec;
  unitCost: Dec;
  salesOrderLineId: string | null;
}

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const parseDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todayUtc = () => parseDate(new Date().toISOString().slice(0, 10));
const toDate = (v: string | Date | undefined) => (v === undefined ? todayUtc() : typeof v === 'string' ? parseDate(v) : v);

function conflict(code: InvoiceErrorCode, message: string): ConflictException {
  const body: InvoiceConflictError = { statusCode: 409, code, message };
  return new ConflictException(body);
}

const REFUSAL_MESSAGES: Record<string, [InvoiceErrorCode | null, string]> = {
  NOT_DRAFT: ['NOT_DRAFT', 'Only a draft can be modified or posted; a posted document is read-only'],
  ALREADY_CANCELLED: [null, 'The document is already cancelled'],
  HAS_PAYMENTS: ['HAS_PAYMENTS', 'The invoice has payments: correct it with a credit note instead'],
  HAS_CREDIT_NOTES: ['HAS_CREDIT_NOTES', 'The invoice has active credit notes: cancel them first'],
  NOT_AN_INVOICE: [null, 'A credit note can only correct a customer invoice'],
  NOT_POSTED: [null, 'Only a posted invoice can be credited'],
  FULLY_CREDITED: ['CREDIT_EXCEEDS_REMAINING', 'The invoice is already fully credited'],
};

function refusalError(reason: string): ConflictException {
  const [code, message] = REFUSAL_MESSAGES[reason] ?? [null, reason];
  return code ? conflict(code, message) : new ConflictException(message);
}

@Injectable()
export class InvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async findAll(q: ListInvoicesQueryDto): Promise<Paginated<InvoiceListItem>> {
    const where: Prisma.InvoiceWhereInput = {
      type: q.type === 'invoice' ? 'CUSTOMER_INVOICE' : q.type === 'credit_note' ? 'CUSTOMER_CREDIT_NOTE' : { in: [...CUSTOMER_TYPES] },
    };
    if (q.status) where.status = q.status;
    if (q.customerId) where.customerId = q.customerId;
    if (q.salesOrderId) where.salesOrderId = q.salesOrderId;
    if (q.dateFrom || q.dateTo) {
      where.issueDate = {
        ...(q.dateFrom ? { gte: parseDate(q.dateFrom) } : {}),
        ...(q.dateTo ? { lte: parseDate(q.dateTo) } : {}),
      };
    }
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { number: contains },
        { customer: { name: contains } },
        { customer: { code: contains } },
        { salesOrder: { number: contains } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ [q.sort]: q.order }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          customer: { select: { id: true, code: true, name: true } },
          salesOrder: { select: { id: true, number: true } },
          originalInvoice: { select: { id: true, number: true } },
        },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    const today = todayUtc();
    return {
      items: rows.map((r) => ({
        id: r.id,
        number: r.number,
        type: r.type as InvoiceListItem['type'],
        status: r.status,
        customer: r.customer!,
        salesOrder: r.salesOrder,
        originalInvoice: r.originalInvoice,
        issueDate: dateOnly(r.issueDate)!,
        dueDate: dateOnly(r.dueDate),
        currency: r.currency,
        total: r.total.toFixed(2),
        amountPaid: r.amountPaid.toFixed(2),
        amountDue: r.total.sub(r.amountPaid).toFixed(2),
        overdue: r.type === 'CUSTOMER_INVOICE' && isOverdue(r.status, r.dueDate, today),
        postedAt: r.postedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, user: RequestUser, db: Db = this.prisma): Promise<InvoiceDetail> {
    const inv = await this.load(db, id);
    let maxQty = new Map<string, Dec>();
    if (inv.status === 'DRAFT' && inv.type === 'CUSTOMER_INVOICE') {
      const soLineIds = inv.lines.map((l) => l.salesOrderLineId).filter((x): x is string => !!x);
      if (soLineIds.length) maxQty = await this.invoiceableByLine(db, soLineIds, inv.id);
    }
    return toDetail(inv, user, maxQty);
  }

  async lookups(): Promise<InvoiceLookups> {
    const [company, taxRates] = await Promise.all([
      this.prisma.companySettings.findUnique({ where: { id: 1 } }),
      this.prisma.taxRate.findMany({ where: { isActive: true }, orderBy: [{ rate: 'asc' }, { name: 'asc' }] }),
    ]);
    return {
      currency: company?.currency ?? 'USD',
      taxRates: taxRates.map((t) => ({ id: t.id, name: t.name, rate: t.rate.toFixed(2) })),
      defaultTaxRateId: company?.defaultTaxRateId ?? null,
    };
  }

  async customerOptions(q: InvoiceSearchQueryDto): Promise<InvoiceCustomerOption[]> {
    const where: Prisma.CustomerWhereInput = { isActive: true };
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ name: contains }, { code: contains }];
    }
    return this.prisma.customer.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 20,
      select: { id: true, code: true, name: true, paymentTermDays: true },
    });
  }

  async productOptions(q: InvoiceSearchQueryDto): Promise<InvoiceProductOption[]> {
    const where: Prisma.ProductWhereInput = { isActive: true };
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ name: contains }, { sku: contains }, { barcode: contains }];
    }
    const [products, company] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { name: 'asc' },
        take: 20,
        include: { taxRate: true, baseUnit: { select: { code: true } } },
      }),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, include: { defaultTaxRate: true } }),
    ]);
    return products.map((p) => {
      const tax = p.taxRate ?? company?.defaultTaxRate ?? null;
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        salePrice: p.salePrice.toString(),
        baseUnitCode: p.baseUnit.code,
        taxRateId: tax?.id ?? null,
        taxRate: (tax?.rate ?? ZERO).toFixed(2),
      };
    });
  }

  async invoiceableOrders(q: InvoiceSearchQueryDto): Promise<InvoiceableOrderOption[]> {
    const where: Prisma.SalesOrderWhereInput = { confirmedAt: { not: null }, status: { not: 'CANCELLED' } };
    if (q.customerId) where.customerId = q.customerId;
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ number: contains }, { customer: { name: contains } }, { customer: { code: contains } }];
    }
    const orders = await this.prisma.salesOrder.findMany({
      where,
      orderBy: { orderDate: 'desc' },
      take: 50,
      include: {
        customer: { select: { id: true, code: true, name: true } },
        lines: { select: { id: true } },
      },
    });
    const available = await this.invoiceableByLine(
      this.prisma,
      orders.flatMap((o) => o.lines.map((l) => l.id)),
    );
    return orders
      .map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
        customer: o.customer,
        orderDate: dateOnly(o.orderDate)!,
        total: o.total.toFixed(2),
        invoiceableLines: o.lines.filter((l) => (available.get(l.id) ?? ZERO).gt(0)).length,
      }))
      .sort((a, b) => Number(b.invoiceableLines > 0) - Number(a.invoiceableLines > 0))
      .slice(0, 20);
  }

  async invoiceable(salesOrderId: string, db: Db = this.prisma): Promise<InvoiceableOrder> {
    const order = await db.salesOrder.findUnique({
      where: { id: salesOrderId },
      include: {
        customer: { select: { id: true, code: true, name: true, paymentTermDays: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: {
            product: { select: { id: true, sku: true, name: true } },
            unit: { select: { code: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Sales order not found');
    const used = await this.usedByLine(db, order.lines.map((l) => l.id));
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      customer: order.customer,
      orderDate: dateOnly(order.orderDate)!,
      discountType: order.discountType,
      discountValue: order.discountValue.toString(),
      subtotal: order.subtotal.toFixed(2),
      lines: order.lines.map((l) => {
        const u = used.get(l.id);
        const invoiced = toLineUnits(u?.invoicedBase ?? ZERO, l.unitFactor);
        const credited = toLineUnits(u?.returnCreditedBase ?? ZERO, l.unitFactor);
        return {
          salesOrderLineId: l.id,
          lineNo: l.lineNo,
          product: l.product,
          unitCode: l.unit.code,
          ordered: l.quantity.toString(),
          delivered: l.deliveredQty.toString(),
          invoiced: invoiced.sub(credited).toString(),
          invoiceable: invoiceableQty(l.deliveredQty, invoiced, credited).toString(),
          unitPrice: l.unitPrice.toString(),
          discountPct: l.discountPct.toFixed(2),
          taxRate: l.taxRate.toFixed(2),
        };
      }),
    };
  }

  // ── Create / update drafts ────────────────────────────────────────────────

  async create(dto: CreateInvoiceDto, user: RequestUser): Promise<InvoiceDetail> {
    return this.prisma.$transaction(async (tx) => {
      let customerId = dto.customerId;
      let discount: DocumentDiscount | null = null;
      let lineInputs: InvoiceLineDto[] | undefined = dto.lines;

      if (dto.salesOrderId) {
        await this.lockOrder(tx, dto.salesOrderId);
        const order = await tx.salesOrder.findUnique({ where: { id: dto.salesOrderId } });
        if (!order) throw new BadRequestException('Unknown sales order');
        if (!order.confirmedAt || order.status === 'CANCELLED') {
          throw new ConflictException('Only a confirmed, not cancelled sales order can be invoiced');
        }
        if (customerId && customerId !== order.customerId) {
          throw new BadRequestException('The customer must be the customer of the sales order');
        }
        customerId = order.customerId;
        discount = proratedDiscount(order.discountType, order.discountValue, order.subtotal);
        if (!lineInputs) {
          const available = await this.invoiceable(order.id, tx);
          lineInputs = available.lines
            .filter((l) => D(l.invoiceable).gt(0))
            .map((l) => ({ salesOrderLineId: l.salesOrderLineId, quantity: l.invoiceable }));
          if (!lineInputs.length) {
            throw conflict(
              'NOTHING_TO_INVOICE',
              `Nothing to invoice on ${order.number}: no delivered quantity is left to invoice`,
            );
          }
        }
      }
      if (!customerId) throw new BadRequestException('customerId or salesOrderId is required');
      if (!lineInputs?.length) throw new BadRequestException('The invoice needs at least one line');
      const customer = await this.assertCustomerActive(tx, customerId);

      if (dto.discountType !== undefined) discount = this.discountOf(dto.discountType, dto.discountValue);
      const lines = await this.resolveLines(tx, lineInputs, dto.salesOrderId ?? null, null);
      const issueDate = dto.issueDate ? parseDate(dto.issueDate) : todayUtc();
      const dueDate = dto.dueDate ? parseDate(dto.dueDate) : dueDateFor(issueDate, customer.paymentTermDays);
      const company = await tx.companySettings.findUnique({ where: { id: 1 } });

      const invoice = await tx.invoice.create({
        data: {
          number: draftNumber(),
          type: 'CUSTOMER_INVOICE',
          status: 'DRAFT',
          customerId,
          salesOrderId: dto.salesOrderId ?? null,
          issueDate,
          dueDate,
          currency: company?.currency ?? 'USD',
          notes: dto.notes ?? null,
          createdById: user.id,
        },
      });
      await this.writeLines(tx, invoice.id, lines, discount, false);
      await this.audit.log(user, 'Invoice', 'create', null, await this.snapshot(tx, invoice.id), {
        entityId: invoice.id,
        tx,
      });
      return this.findOne(invoice.id, user, tx);
    });
  }

  async update(id: string, dto: UpdateInvoiceDto, user: RequestUser): Promise<InvoiceDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, id);
      const inv = await this.load(tx, id);
      const reason = refusal(inv.status, 'edit', await this.stateContext(tx, inv));
      if (reason) throw refusalError(reason);
      const before = await this.snapshot(tx, id);
      const isCredit = inv.type === 'CUSTOMER_CREDIT_NOTE';
      if (isCredit && (dto.lines || dto.customerId || dto.discountType !== undefined || dto.discountValue !== undefined)) {
        throw new BadRequestException(
          'Only the dates and notes of a credit note can be changed; cancel it and create another to change its lines',
        );
      }

      let customer = inv.customer!;
      if (dto.customerId && dto.customerId !== inv.customerId) {
        if (inv.salesOrderId) throw new BadRequestException('The customer of an invoice made from an order cannot change');
        customer = await this.assertCustomerActive(tx, dto.customerId);
      }
      const issueDate = dto.issueDate ? parseDate(dto.issueDate) : inv.issueDate;
      const dueDate =
        dto.dueDate !== undefined
          ? dto.dueDate
            ? parseDate(dto.dueDate)
            : dueDateFor(issueDate, customer.paymentTermDays)
          : dto.issueDate || dto.customerId
            ? dueDateFor(issueDate, customer.paymentTermDays)
            : inv.dueDate;

      await tx.invoice.update({
        where: { id },
        data: {
          customerId: customer.id,
          issueDate,
          dueDate,
          notes: dto.notes !== undefined ? dto.notes : undefined,
        },
      });

      if (!isCredit) {
        const discount =
          dto.discountType !== undefined || dto.discountValue !== undefined
            ? this.discountOf(
                dto.discountType !== undefined ? dto.discountType : inv.discountType,
                dto.discountValue ?? inv.discountValue.toString(),
              )
            : inv.discountType
              ? { type: inv.discountType, value: inv.discountValue }
              : null;
        if (inv.salesOrderId && dto.lines) await this.lockOrder(tx, inv.salesOrderId);
        const lines = dto.lines
          ? await this.resolveLines(tx, dto.lines, inv.salesOrderId, id)
          : inv.lines.map(fromStoredLine);
        await this.writeLines(tx, id, lines, discount, true);
      }
      await this.audit.log(user, 'Invoice', 'update', before, await this.snapshot(tx, id), { entityId: id, tx });
      return this.findOne(id, user, tx);
    });
  }

  // ── Status changes ────────────────────────────────────────────────────────

  async post(id: string, user: RequestUser, outerTx?: Tx): Promise<InvoiceDetail> {
    const run = async (tx: Tx) => {
      await this.lockInvoice(tx, id);
      const inv = await this.load(tx, id);
      const reason = refusal(inv.status, 'post', await this.stateContext(tx, inv));
      if (reason) throw refusalError(reason);
      if (!inv.lines.length) throw new ConflictException('The document has no lines');
      if (!inv.total.gt(0)) throw new ConflictException('The total must be greater than 0');
      const customer = inv.customer!;
      if (!customer.isActive) throw new ConflictException('The customer is inactive');

      if (inv.type === 'CUSTOMER_INVOICE' && inv.salesOrderId) {
        // Another draft may have taken the same quantities since this one was saved.
        await this.lockOrder(tx, inv.salesOrderId);
        await this.resolveLines(
          tx,
          inv.lines.filter((l) => l.salesOrderLineId).map((l) => ({ salesOrderLineId: l.salesOrderLineId!, quantity: l.quantity.toString() })),
          inv.salesOrderId,
          inv.id,
        );
      }
      if (inv.type === 'CUSTOMER_CREDIT_NOTE' && inv.originalInvoiceId) {
        await this.lockInvoice(tx, inv.originalInvoiceId);
        const original = await tx.invoice.findUniqueOrThrow({ where: { id: inv.originalInvoiceId } });
        if (!['POSTED', 'PARTIALLY_PAID', 'PAID'].includes(original.status)) {
          throw new ConflictException('The original invoice is no longer posted');
        }
        const others = await this.activeCreditTotal(tx, original.id, inv.id);
        if (exceedsCredit(inv.total, original.total, others)) {
          throw conflict(
            'CREDIT_EXCEEDS_REMAINING',
            `The credit note total ${inv.total.toFixed(2)} exceeds what is left to credit on ${original.number} (${creditRemaining(original.total, others).toFixed(2)})`,
          );
        }
      }

      const before = await this.snapshot(tx, id);
      const number = await this.sequences.next(inv.type, tx, inv.issueDate);
      await tx.invoice.update({ where: { id }, data: { number, status: 'POSTED', postedAt: new Date() } });
      await this.audit.log(user, 'Invoice', 'post', before, await this.snapshot(tx, id), { entityId: id, tx });
      return this.findOne(id, user, tx);
    };
    return outerTx ? run(outerTx) : this.prisma.$transaction(run);
  }

  async cancel(id: string, user: RequestUser): Promise<InvoiceDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, id);
      const inv = await this.load(tx, id);
      const reason = refusal(inv.status, 'cancel', await this.stateContext(tx, inv));
      if (reason) throw refusalError(reason);
      const before = await this.snapshot(tx, id);
      await tx.invoice.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.log(user, 'Invoice', 'cancel', before, await this.snapshot(tx, id), { entityId: id, tx });
      return this.findOne(id, user, tx);
    });
  }

  // ── Credit notes ──────────────────────────────────────────────────────────

  /** POST /:id/credit-note — draft credit note from a posted invoice (whole or chosen lines). */
  async creditNoteFromInvoice(id: string, dto: CreateCreditNoteDto, user: RequestUser): Promise<InvoiceDetail> {
    return this.createCreditNote(
      { invoiceId: id, lines: dto.lines, issueDate: dto.issueDate, notes: dto.notes },
      user,
    );
  }

  /** See the signature documented at the top of this file. */
  async createCreditNote(source: string | CreditNoteSource, user: RequestUser, tx?: Tx): Promise<InvoiceDetail> {
    const src: CreditNoteSource = typeof source === 'string' ? { invoiceId: source } : source;
    const run = async (t: Tx) => {
      let customerId = src.customerId;
      let salesOrderId: string | null = null;
      let discount: DocumentDiscount | null = null;
      let lines: ResolvedInvoiceLine[] = [];
      let original: Prisma.InvoiceGetPayload<{ include: { lines: true } }> | null = null;

      if (src.invoiceId) {
        await this.lockInvoice(t, src.invoiceId);
        original = await t.invoice.findUnique({
          where: { id: src.invoiceId },
          include: { lines: { orderBy: { lineNo: 'asc' } } },
        });
        if (!original) throw new NotFoundException('Invoice not found');
        const inv = await this.load(t, original.id);
        const reason = refusal(original.status, 'creditNote', await this.stateContext(t, inv));
        if (reason) throw refusalError(reason);
        if (customerId && customerId !== original.customerId) {
          throw new BadRequestException('The customer must be the customer of the invoice');
        }
        customerId = original.customerId!;
        salesOrderId = original.salesOrderId;
        const origLines = new Map(original.lines.map((l) => [l.id, l]));

        const wanted = src.lines ?? original.lines.map((l) => ({ invoiceLineId: l.id, quantity: l.quantity }));
        const errors: string[] = [];
        const qtyByOrigLine = new Map<string, Dec>();
        wanted.forEach((w, i) => {
          const n = i + 1;
          const qty = D(w.quantity);
          if (!qty.gt(0)) return errors.push(`line ${n}: quantity must be greater than 0`);
          if (w.invoiceLineId) {
            const o = origLines.get(w.invoiceLineId);
            if (!o) return errors.push(`line ${n}: not a line of invoice ${original!.number}`);
            const total = (qtyByOrigLine.get(o.id) ?? ZERO).add(qty);
            if (total.gt(o.quantity)) {
              return errors.push(`line ${n}: quantity ${total} exceeds the invoiced quantity ${o.quantity}`);
            }
            qtyByOrigLine.set(o.id, total);
            lines.push({ ...fromStoredLine(o), quantity: qty });
          } else {
            const explicit = explicitLine(w, n, errors);
            if (explicit) lines.push(explicit);
          }
        });
        if (errors.length) throw new BadRequestException(errors);

        const fullCopy =
          original.lines.length > 0 &&
          original.lines.every((l) => (qtyByOrigLine.get(l.id) ?? ZERO).eq(l.quantity)) &&
          lines.length === original.lines.length;
        discount = fullCopy
          ? original.discountType
            ? { type: original.discountType, value: original.discountValue }
            : null
          : proratedDiscount(original.discountType, original.discountValue, original.subtotal);
      } else {
        if (!customerId) throw new BadRequestException('invoiceId or customerId is required');
        if (!src.lines?.length) throw new BadRequestException('The credit note needs at least one line');
        const errors: string[] = [];
        src.lines.forEach((w, i) => {
          if (w.invoiceLineId) return errors.push(`line ${i + 1}: invoiceLineId needs invoiceId`);
          const l = explicitLine(w, i + 1, errors);
          if (l) lines.push(l);
        });
        if (errors.length) throw new BadRequestException(errors);
      }

      const customer = await t.customer.findUnique({ where: { id: customerId } });
      if (!customer) throw new BadRequestException('Unknown customer');
      if (src.customerReturnId) {
        const taken = await t.invoice.findUnique({ where: { customerReturnId: src.customerReturnId } });
        if (taken) throw new ConflictException('This customer return already has a credit note');
      }

      const issueDate = toDate(src.issueDate);
      const company = await t.companySettings.findUnique({ where: { id: 1 } });
      const note = await t.invoice.create({
        data: {
          number: draftNumber(),
          type: 'CUSTOMER_CREDIT_NOTE',
          status: 'DRAFT',
          customerId: customer.id,
          salesOrderId,
          originalInvoiceId: original?.id ?? null,
          customerReturnId: src.customerReturnId ?? null,
          issueDate,
          dueDate: issueDate,
          currency: original?.currency ?? company?.currency ?? 'USD',
          notes: src.notes ?? null,
          createdById: user.id,
        },
      });
      const totals = await this.writeLines(t, note.id, lines, discount, false);
      if (original) {
        const others = await this.activeCreditTotal(t, original.id, note.id);
        if (exceedsCredit(totals.total, original.total, others)) {
          throw conflict(
            'CREDIT_EXCEEDS_REMAINING',
            `The credit note total ${totals.total.toFixed(2)} exceeds what is left to credit on ${original.number} (${creditRemaining(original.total, others).toFixed(2)})`,
          );
        }
      }
      await this.audit.log(user, 'Invoice', 'create', null, await this.snapshot(t, note.id), {
        entityId: note.id,
        tx: t,
      });
      if (src.post) return this.post(note.id, user, t);
      return this.findOne(note.id, user, t);
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  // ── PDF ───────────────────────────────────────────────────────────────────

  async pdfFile(id: string, lang: InvoicePdfLang): Promise<{ buffer: Buffer; filename: string }> {
    const inv = await this.load(this.prisma, id);
    const spec = buildInvoicePdf(inv, lang);
    const buffer = await this.pdf.businessDocument(spec, { labels: spec.pageLabels, rtl: lang === 'ar' });
    return { buffer, filename: `${inv.number}.pdf` };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private async load(db: Db, id: string): Promise<InvoiceWithDetail> {
    const inv = await db.invoice.findUnique({ where: { id }, include: DETAIL_INCLUDE });
    if (!inv || !(CUSTOMER_TYPES as readonly string[]).includes(inv.type)) {
      throw new NotFoundException('Invoice not found');
    }
    return inv;
  }

  private async lockInvoice(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
  }

  /** Serialises invoiceable-quantity checks on the same order. */
  private async lockOrder(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${id}::uuid FOR UPDATE`;
  }

  private async stateContext(db: Db, inv: InvoiceWithDetail): Promise<InvoiceStateContext> {
    const credited = inv.type === 'CUSTOMER_INVOICE' ? await this.activeCreditTotal(db, inv.id) : ZERO;
    return {
      type: inv.type as InvoiceStateContext['type'],
      amountPaid: inv.amountPaid,
      allocationCount: inv.allocations.length,
      activeCreditNotes: inv.creditNotes.filter((c) => c.status !== 'CANCELLED').length,
      creditableRemaining: creditRemaining(inv.total, credited),
    };
  }

  /** Total of the not-cancelled credit notes of an invoice (drafts included). */
  private async activeCreditTotal(db: Db, invoiceId: string, excludeId?: string): Promise<Dec> {
    const agg = await db.invoice.aggregate({
      where: {
        originalInvoiceId: invoiceId,
        type: 'CUSTOMER_CREDIT_NOTE',
        status: { not: 'CANCELLED' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      _sum: { total: true },
    });
    return agg._sum.total ?? ZERO;
  }

  /**
   * Per sales order line, in BASE units: quantity on active invoices (drafts included) and quantity
   * credited by active credit notes made for a customer return.
   */
  private async usedByLine(db: Db, soLineIds: string[], excludeInvoiceId?: string | null) {
    const map = new Map<string, { invoicedBase: Dec; returnCreditedBase: Dec }>();
    if (!soLineIds.length) return map;
    const rows = await db.invoiceLine.findMany({
      where: {
        salesOrderLineId: { in: soLineIds },
        invoice: {
          status: { not: 'CANCELLED' },
          ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}),
          OR: [{ type: 'CUSTOMER_INVOICE' }, { type: 'CUSTOMER_CREDIT_NOTE', customerReturnId: { not: null } }],
        },
      },
      select: { salesOrderLineId: true, quantity: true, unitFactor: true, invoice: { select: { type: true } } },
    });
    for (const r of rows) {
      const cur = map.get(r.salesOrderLineId!) ?? { invoicedBase: ZERO, returnCreditedBase: ZERO };
      const base = r.quantity.mul(r.unitFactor);
      if (r.invoice.type === 'CUSTOMER_INVOICE') cur.invoicedBase = cur.invoicedBase.add(base);
      else cur.returnCreditedBase = cur.returnCreditedBase.add(base);
      map.set(r.salesOrderLineId!, cur);
    }
    return map;
  }

  /** Invoiceable quantity (line unit) per sales order line, ignoring `excludeInvoiceId`. */
  private async invoiceableByLine(db: Db, soLineIds: string[], excludeInvoiceId?: string | null) {
    const [soLines, used] = await Promise.all([
      db.salesOrderLine.findMany({
        where: { id: { in: soLineIds } },
        select: { id: true, deliveredQty: true, unitFactor: true },
      }),
      this.usedByLine(db, soLineIds, excludeInvoiceId),
    ]);
    const map = new Map<string, Dec>();
    for (const l of soLines) {
      const u = used.get(l.id);
      map.set(
        l.id,
        invoiceableQty(
          l.deliveredQty,
          toLineUnits(u?.invoicedBase ?? ZERO, l.unitFactor),
          toLineUnits(u?.returnCreditedBase ?? ZERO, l.unitFactor),
        ),
      );
    }
    return map;
  }

  private async assertCustomerActive(db: Db, customerId: string) {
    const c = await db.customer.findUnique({ where: { id: customerId } });
    if (!c) throw new BadRequestException('Unknown customer');
    if (!c.isActive) throw new BadRequestException('The customer is inactive');
    return c;
  }

  private discountOf(type: 'PERCENT' | 'AMOUNT' | null | undefined, value: string | undefined): DocumentDiscount | null {
    if (!type) return null;
    const v = D(value ?? 0);
    if (type === 'PERCENT' && v.gt(100)) throw new BadRequestException('A percentage discount cannot exceed 100');
    return { type, value: v };
  }

  /**
   * Validates the lines of an invoice and fills every value server-side.
   * Order lines: product, price, discount, tax, factor and cost come from the order line; the quantity
   * may not exceed the invoiceable quantity (409 QUANTITY_EXCEEDS_INVOICEABLE).
   */
  async resolveLines(
    db: Db,
    input: InvoiceLineDto[],
    salesOrderId: string | null,
    excludeInvoiceId: string | null,
  ): Promise<ResolvedInvoiceLine[]> {
    const soLineIds = [...new Set(input.map((l) => l.salesOrderLineId).filter((x): x is string => !!x))];
    const productIds = [...new Set(input.filter((l) => !l.salesOrderLineId && l.productId).map((l) => l.productId!))];
    const taxIds = [...new Set(input.map((l) => l.taxRateId).filter((x): x is string => !!x))];
    if (soLineIds.length && !salesOrderId) {
      throw new BadRequestException('Order lines need an invoice made from a sales order');
    }
    const [soLines, products, taxes, company, available] = await Promise.all([
      soLineIds.length
        ? db.salesOrderLine.findMany({
            where: { id: { in: soLineIds } },
            include: { product: { select: { name: true, sku: true } }, unit: { select: { code: true } } },
          })
        : [],
      productIds.length ? db.product.findMany({ where: { id: { in: productIds } }, include: { taxRate: true } }) : [],
      taxIds.length ? db.taxRate.findMany({ where: { id: { in: taxIds } } }) : [],
      db.companySettings.findUnique({ where: { id: 1 }, include: { defaultTaxRate: true } }),
      soLineIds.length ? this.invoiceableByLine(db, soLineIds, excludeInvoiceId) : new Map<string, Dec>(),
    ]);
    const soById = new Map(soLines.map((l) => [l.id, l]));
    const prodById = new Map(products.map((p) => [p.id, p]));
    const taxById = new Map(taxes.map((t) => [t.id, t]));
    const defaultTax = company?.defaultTaxRate ?? null;
    const errors: string[] = [];
    const exceeded: string[] = [];
    const takenBySoLine = new Map<string, Dec>();
    const out: ResolvedInvoiceLine[] = [];

    input.forEach((l, i) => {
      const n = i + 1;
      const quantity = D(l.quantity);
      if (!quantity.gt(0)) return errors.push(`line ${n}: quantity must be greater than 0`);
      let tax: { id: string; rate: Dec } | null = null;
      if (l.taxRateId) {
        const t = taxById.get(l.taxRateId);
        if (!t) return errors.push(`line ${n}: unknown tax rate`);
        tax = t;
      }

      if (l.salesOrderLineId) {
        const so = soById.get(l.salesOrderLineId);
        if (!so || so.salesOrderId !== salesOrderId) return errors.push(`line ${n}: not a line of the invoice's sales order`);
        const taken = (takenBySoLine.get(so.id) ?? ZERO).add(quantity);
        takenBySoLine.set(so.id, taken);
        const max = available.get(so.id) ?? ZERO;
        if (taken.gt(max)) {
          exceeded.push(`line ${n} (${so.product.sku}): ${taken} ${so.unit.code} > invoiceable ${max} ${so.unit.code}`);
        }
        out.push({
          productId: so.productId,
          description: l.description || so.product.name,
          quantity,
          unitPrice: so.unitPrice,
          discountPct: so.discountPct,
          taxRateId: null,
          taxRate: so.taxRate,
          unitFactor: so.unitFactor,
          unitCost: so.unitCost,
          salesOrderLineId: so.id,
        });
        return;
      }

      const discountPct = D(l.discountPct ?? 0);
      if (l.productId) {
        const p = prodById.get(l.productId);
        if (!p) return errors.push(`line ${n}: unknown product`);
        if (!p.isActive) return errors.push(`line ${n}: product ${p.sku} is inactive`);
        const t = tax ?? p.taxRate ?? defaultTax;
        out.push({
          productId: p.id,
          description: l.description || p.name,
          quantity,
          unitPrice: l.unitPrice !== undefined ? D(l.unitPrice) : p.salePrice,
          discountPct,
          taxRateId: t?.id ?? null,
          taxRate: t?.rate ?? ZERO,
          unitFactor: D(1),
          unitCost: currentUnitCost(p.averageCost, p.purchasePrice),
          salesOrderLineId: null,
        });
        return;
      }

      if (!l.description) return errors.push(`line ${n}: a product or a description is required`);
      if (l.unitPrice === undefined) return errors.push(`line ${n}: unitPrice is required for a free-text line`);
      const t = tax ?? defaultTax;
      out.push({
        productId: null,
        description: l.description,
        quantity,
        unitPrice: D(l.unitPrice),
        discountPct,
        taxRateId: t?.id ?? null,
        taxRate: t?.rate ?? ZERO,
        unitFactor: D(1),
        unitCost: ZERO,
        salesOrderLineId: null,
      });
    });
    if (errors.length) throw new BadRequestException(errors);
    if (exceeded.length) {
      throw conflict(
        'QUANTITY_EXCEEDS_INVOICEABLE',
        `Quantities exceed what is delivered and not yet invoiced: ${exceeded.join('; ')}`,
      );
    }
    return out;
  }

  /** Replaces the lines and stores the server-computed totals. */
  private async writeLines(
    tx: Tx,
    invoiceId: string,
    lines: ResolvedInvoiceLine[],
    discount: DocumentDiscount | null,
    replace: boolean,
  ) {
    const totals = computeTotals(lines, discount);
    if (replace) await tx.invoiceLine.deleteMany({ where: { invoiceId } });
    await tx.invoiceLine.createMany({
      data: lines.map((l, i) => ({
        invoiceId,
        lineNo: i + 1,
        productId: l.productId,
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPct: l.discountPct,
        taxRateId: l.taxRateId,
        taxRate: l.taxRate,
        lineSubtotal: totals.lines[i].lineSubtotal,
        lineTax: totals.lines[i].lineTax,
        lineTotal: totals.lines[i].lineTotal,
        unitFactor: l.unitFactor,
        unitCost: l.unitCost,
        salesOrderLineId: l.salesOrderLineId,
      })),
    });
    await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        discountType: discount?.type ?? null,
        discountValue: discount ? D(discount.value) : ZERO,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        total: totals.total,
      },
    });
    return totals;
  }

  private async snapshot(db: Db, id: string): Promise<Prisma.InputJsonObject> {
    const i = await db.invoice.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    return {
      number: i.number,
      type: i.type,
      status: i.status,
      customerId: i.customerId,
      salesOrderId: i.salesOrderId,
      originalInvoiceId: i.originalInvoiceId,
      customerReturnId: i.customerReturnId,
      issueDate: dateOnly(i.issueDate),
      dueDate: dateOnly(i.dueDate),
      discountType: i.discountType,
      discountValue: i.discountValue.toString(),
      subtotal: i.subtotal.toString(),
      discountTotal: i.discountTotal.toString(),
      taxTotal: i.taxTotal.toString(),
      total: i.total.toString(),
      amountPaid: i.amountPaid.toString(),
      notes: i.notes,
      postedAt: i.postedAt?.toISOString() ?? null,
      lines: i.lines.map((l) => ({
        lineNo: l.lineNo,
        productId: l.productId,
        description: l.description,
        quantity: l.quantity.toString(),
        unitPrice: l.unitPrice.toString(),
        discountPct: l.discountPct.toString(),
        taxRate: l.taxRate.toString(),
        lineTotal: l.lineTotal.toString(),
        salesOrderLineId: l.salesOrderLineId,
      })),
    };
  }
}

/** Base quantity → units of a line with `factor` base units per unit. */
function toLineUnits(base: Dec, factor: Dec): Dec {
  return factor.gt(0) ? round4(base.div(factor)) : base;
}

type StoredLine = Prisma.InvoiceLineGetPayload<object>;

function fromStoredLine(l: StoredLine): ResolvedInvoiceLine {
  return {
    productId: l.productId,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRateId: l.taxRateId,
    taxRate: l.taxRate,
    unitFactor: l.unitFactor,
    unitCost: l.unitCost,
    salesOrderLineId: l.salesOrderLineId,
  };
}

function explicitLine(w: CreditNoteSourceLine, n: number, errors: string[]): ResolvedInvoiceLine | null {
  const quantity = D(w.quantity);
  if (!quantity.gt(0)) return errors.push(`line ${n}: quantity must be greater than 0`), null;
  if (w.unitPrice === undefined) return errors.push(`line ${n}: unitPrice is required`), null;
  if (!w.productId && !w.description) return errors.push(`line ${n}: a product or a description is required`), null;
  return {
    productId: w.productId ?? null,
    description: w.description ?? '',
    quantity,
    unitPrice: D(w.unitPrice),
    discountPct: D(w.discountPct ?? 0),
    taxRateId: null,
    taxRate: D(w.taxRate ?? 0),
    unitFactor: D(w.unitFactor ?? 1),
    unitCost: D(w.unitCost ?? 0),
    salesOrderLineId: w.salesOrderLineId ?? null,
  };
}

/** Builds the API detail. Exported for tests. */
export function toDetail(i: InvoiceWithDetail, user: RequestUser, maxQty: Map<string, Dec>): InvoiceDetail {
  const creditedTotal = i.creditNotes.filter((c) => c.status !== 'CANCELLED').reduce((a, c) => a.add(c.total), ZERO);
  const ctx: InvoiceStateContext = {
    type: i.type as InvoiceStateContext['type'],
    amountPaid: i.amountPaid,
    allocationCount: i.allocations.length,
    activeCreditNotes: i.creditNotes.filter((c) => c.status !== 'CANCELLED').length,
    creditableRemaining: creditRemaining(i.total, creditedTotal),
  };
  const has = (p: Parameters<RequestUser['permissions']['has']>[0]) => user.permissions.has(p);
  const allowed = (a: InvoiceAction) => refusal(i.status as SharedInvoiceStatus, a, ctx) === null;
  const c = i.customer!;
  return {
    id: i.id,
    number: i.number,
    type: i.type as InvoiceDetail['type'],
    status: i.status,
    customer: {
      id: c.id,
      code: c.code,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      taxId: c.taxId,
      paymentTermDays: c.paymentTermDays,
    },
    salesOrder: i.salesOrder,
    originalInvoice: i.originalInvoice,
    customerReturn: i.customerReturn,
    issueDate: dateOnly(i.issueDate)!,
    dueDate: dateOnly(i.dueDate),
    currency: i.currency,
    discountType: i.discountType,
    discountValue: i.discountValue.toString(),
    subtotal: i.subtotal.toFixed(2),
    discountTotal: i.discountTotal.toFixed(2),
    taxTotal: i.taxTotal.toFixed(2),
    total: i.total.toFixed(2),
    netTotal: i.total.sub(i.taxTotal).toFixed(2),
    amountPaid: i.amountPaid.toFixed(2),
    amountDue: i.total.sub(i.amountPaid).toFixed(2),
    overdue: i.type === 'CUSTOMER_INVOICE' && isOverdue(i.status, i.dueDate, todayUtc()),
    notes: i.notes,
    postedAt: i.postedAt?.toISOString() ?? null,
    createdBy: i.createdBy,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
    lines: i.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      product: l.product,
      description: l.description,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toFixed(2),
      taxRateId: l.taxRateId,
      taxRate: l.taxRate.toFixed(2),
      lineSubtotal: l.lineSubtotal.toFixed(2),
      lineTax: l.lineTax.toFixed(2),
      lineTotal: l.lineTotal.toFixed(2),
      unitFactor: l.unitFactor.toString(),
      unitCode: l.salesOrderLine?.unit.code ?? null,
      salesOrderLineId: l.salesOrderLineId,
      maxQuantity: l.salesOrderLineId && maxQty.has(l.salesOrderLineId) ? maxQty.get(l.salesOrderLineId)!.toString() : null,
    })),
    payments: i.allocations.map((a) => ({
      paymentId: a.payment.id,
      number: a.payment.number,
      paidAt: dateOnly(a.payment.paidAt)!,
      method: a.payment.method,
      amount: a.amount.toFixed(2),
    })),
    creditNotes: i.creditNotes.map((cn) => ({
      id: cn.id,
      number: cn.number,
      status: cn.status,
      total: cn.total.toFixed(2),
      issueDate: dateOnly(cn.issueDate)!,
    })),
    creditedTotal: creditedTotal.toFixed(2),
    creditableRemaining: ctx.creditableRemaining.toFixed(2),
    can: {
      edit: allowed('edit') && has('invoicing.invoice.write'),
      post: allowed('post') && has('invoicing.invoice.post'),
      cancel: allowed('cancel') && has('invoicing.invoice.post'),
      creditNote: allowed('creditNote') && has('invoicing.invoice.post'),
    },
  };
}
