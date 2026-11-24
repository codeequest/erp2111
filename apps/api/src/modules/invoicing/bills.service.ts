import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type {
  BillDetail,
  BillListItem,
  BillLookups,
  BillPoPrefill,
  BillProductOption,
  BillStatus,
  Paginated,
  PoStatus,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { RequestUser } from '../../common/types/request-user';
import { computeTotals, D } from '../../common/document-totals';
import { formatDateOnly, parseDateOnly, todayDateOnly } from '../purchasing/po-rules';
import { BILLED_STATUSES, loadThreeWay } from '../purchasing/three-way';
import { CreateBillDto, ListBillsQueryDto, UpdateBillDto } from './bills.dto';
import {
  BillAction,
  billActionError,
  billAllowedActions,
  billDueDate,
  BillLineError,
  BillLineRequest,
  DRAFT_NUMBER_PREFIX,
  resolveBillLine,
  ResolvedBillLine,
} from './bills-rules';

type Tx = Prisma.TransactionClient;

const REF = { select: { id: true, code: true, name: true } } as const;
const BILLABLE_PO_STATUSES: PoStatus[] = ['CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED'];

const BILL_LIST_INCLUDE = {
  supplier: REF,
  purchaseOrder: { select: { id: true, number: true } },
} satisfies Prisma.InvoiceInclude;

const BILL_DETAIL_INCLUDE = {
  ...BILL_LIST_INCLUDE,
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, sku: true, name: true } },
      purchaseOrderLine: { select: { unit: REF } },
    },
  },
} satisfies Prisma.InvoiceInclude;

type BillListRow = Prisma.InvoiceGetPayload<{ include: typeof BILL_LIST_INCLUDE }>;
type BillDetailRow = Prisma.InvoiceGetPayload<{ include: typeof BILL_DETAIL_INCLUDE }>;

function publicNumber(n: string): string | null {
  return n.startsWith(DRAFT_NUMBER_PREFIX) ? null : n;
}

function toListItem(b: BillListRow): BillListItem {
  return {
    id: b.id,
    number: publicNumber(b.number),
    status: b.status as BillStatus,
    supplier: b.supplier ?? { id: '', code: '', name: '' },
    supplierRef: b.supplierRef,
    purchaseOrder: b.purchaseOrder,
    issueDate: formatDateOnly(b.issueDate),
    dueDate: b.dueDate ? formatDateOnly(b.dueDate) : null,
    currency: b.currency,
    total: b.total.toFixed(2),
    amountPaid: b.amountPaid.toFixed(2),
    balance: b.total.sub(b.amountPaid).toFixed(2),
    createdAt: b.createdAt.toISOString(),
  };
}

function snapshot(b: BillDetailRow): Prisma.InputJsonObject {
  return {
    number: b.number,
    status: b.status,
    supplierId: b.supplierId,
    supplierRef: b.supplierRef,
    purchaseOrderId: b.purchaseOrderId,
    issueDate: formatDateOnly(b.issueDate),
    dueDate: b.dueDate ? formatDateOnly(b.dueDate) : null,
    subtotal: b.subtotal.toFixed(2),
    taxTotal: b.taxTotal.toFixed(2),
    total: b.total.toFixed(2),
    lines: b.lines.map((l) => ({
      purchaseOrderLineId: l.purchaseOrderLineId,
      productId: l.productId,
      description: l.description,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toString(),
      taxRate: l.taxRate.toString(),
      lineTotal: l.lineTotal.toFixed(2),
    })),
  };
}

@Injectable()
export class BillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async list(q: ListBillsQueryDto): Promise<Paginated<BillListItem>> {
    const where: Prisma.InvoiceWhereInput = { type: 'SUPPLIER_BILL' };
    if (q.status) where.status = q.status;
    if (q.supplierId) where.supplierId = q.supplierId;
    if (q.purchaseOrderId) where.purchaseOrderId = q.purchaseOrderId;
    if (q.from || q.to) {
      where.issueDate = {
        ...(q.from ? { gte: parseDateOnly(q.from) } : {}),
        ...(q.to ? { lte: parseDateOnly(q.to) } : {}),
      };
    }
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ number: contains }, { supplierRef: contains }, { supplier: { name: contains } }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: BILL_LIST_INCLUDE,
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return { items: rows.map(toListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async get(id: string): Promise<BillDetail> {
    const b = await this.prisma.invoice.findUnique({ where: { id }, include: BILL_DETAIL_INCLUDE });
    if (!b || b.type !== 'SUPPLIER_BILL') throw new NotFoundException('Supplier bill not found');
    const threeWay = b.purchaseOrderId ? await loadThreeWay(this.prisma, b.purchaseOrderId) : null;
    return {
      ...toListItem(b),
      notes: b.notes,
      subtotal: b.subtotal.toFixed(2),
      discountTotal: b.discountTotal.toFixed(2),
      taxTotal: b.taxTotal.toFixed(2),
      postedAt: b.postedAt?.toISOString() ?? null,
      createdBy: b.createdBy,
      updatedAt: b.updatedAt.toISOString(),
      lines: b.lines.map((l) => ({
        id: l.id,
        lineNo: l.lineNo,
        product: l.product,
        description: l.description,
        quantity: l.quantity.toString(),
        unitPrice: l.unitPrice.toString(),
        discountPct: l.discountPct.toString(),
        taxRateId: l.taxRateId,
        taxRate: l.taxRate.toString(),
        lineSubtotal: l.lineSubtotal.toFixed(2),
        lineTax: l.lineTax.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
        unitFactor: l.unitFactor.toString(),
        purchaseOrderLineId: l.purchaseOrderLineId,
        unit: l.purchaseOrderLine?.unit ?? null,
      })),
      threeWay,
      ...billAllowedActions(b.status as BillStatus, b.amountPaid),
    };
  }

  async lookups(): Promise<BillLookups> {
    const [suppliers, taxRates, settings, purchaseOrders] = await Promise.all([
      this.prisma.supplier.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, paymentTermDays: true },
      }),
      this.prisma.taxRate.findMany({ where: { isActive: true }, orderBy: { rate: 'asc' } }),
      this.prisma.companySettings.findUnique({ where: { id: 1 } }),
      this.prisma.purchaseOrder.findMany({
        where: { status: { in: BILLABLE_PO_STATUSES } },
        orderBy: [{ orderDate: 'desc' }, { number: 'desc' }],
        take: 200,
        select: { id: true, number: true, status: true, supplierId: true },
      }),
    ]);
    return {
      suppliers,
      taxRates: taxRates.map((t) => ({
        id: t.id,
        name: t.name,
        rate: t.rate.toString(),
        isDefault: t.id === settings?.defaultTaxRateId,
      })),
      purchaseOrders: purchaseOrders.map((p) => ({ ...p, status: p.status as PoStatus })),
      currency: settings?.currency ?? 'USD',
    };
  }

  async productOptions(search?: string | null): Promise<BillProductOption[]> {
    const where: Prisma.ProductWhereInput = { isActive: true };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [{ name: contains }, { sku: contains }, { barcode: contains }];
    }
    const products = await this.prisma.product.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 20,
      include: { taxRate: { select: { rate: true } } },
    });
    return products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      purchasePrice: p.purchasePrice.toString(),
      taxRateId: p.taxRateId,
      taxRate: (p.taxRate?.rate ?? D(0)).toString(),
    }));
  }

  /** Lines proposed for a bill on a PO: received - already billed (> 0 only). */
  async prefillFromPo(purchaseOrderId: string): Promise<BillPoPrefill> {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      include: {
        supplier: { select: { id: true, code: true, name: true, paymentTermDays: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: {
            product: { select: { id: true, sku: true, name: true } },
            unit: REF,
            invoiceLines: {
              where: { invoice: { type: 'SUPPLIER_BILL', status: { in: [...BILLED_STATUSES] } } },
              select: { quantity: true },
            },
          },
        },
      },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    if (!BILLABLE_PO_STATUSES.includes(po.status as PoStatus)) {
      throw new ConflictException(`A purchase order in status ${po.status} cannot be billed`);
    }
    const lines = po.lines
      .map((l) => {
        const billed = l.invoiceLines.reduce((s, b) => s.add(b.quantity), D(0));
        const proposed = l.receivedQty.sub(billed);
        return {
          purchaseOrderLineId: l.id,
          lineNo: l.lineNo,
          product: l.product,
          unit: l.unit,
          unitFactor: l.unitFactor.toString(),
          orderedQty: l.quantity.toString(),
          receivedQty: l.receivedQty.toString(),
          billedQty: billed.toString(),
          proposedQty: proposed.toString(),
          unitPrice: l.unitPrice.toString(),
          discountPct: l.discountPct.toString(),
          taxRate: l.taxRate.toString(),
          _proposed: proposed,
        };
      })
      .filter((l) => l._proposed.gt(0))
      .map(({ _proposed, ...l }) => l);
    return {
      purchaseOrder: { id: po.id, number: po.number, status: po.status as PoStatus },
      supplier: po.supplier,
      lines,
    };
  }

  // ── Write ─────────────────────────────────────────────────────────────────

  async create(dto: CreateBillDto, user: RequestUser): Promise<BillDetail> {
    const id = await this.prisma.$transaction(async (tx) => {
      const supplier = await this.activeSupplier(tx, dto.supplierId);
      const purchaseOrderId = await this.checkPo(tx, dto.purchaseOrderId ?? null, dto.supplierId);
      await this.assertRefFree(tx, dto.supplierId, dto.supplierRef ?? null, null);
      const issueDate = parseDateOnly(dto.issueDate ?? todayDateOnly());
      const lines = await this.resolveLines(tx, dto.lines, purchaseOrderId);
      const totals = computeTotals(lines);
      const settings = await tx.companySettings.findUnique({ where: { id: 1 }, select: { currency: true } });

      const bill = await tx.invoice.create({
        data: {
          number: `${DRAFT_NUMBER_PREFIX}${randomUUID()}`,
          type: 'SUPPLIER_BILL',
          status: 'DRAFT',
          supplierId: dto.supplierId,
          supplierRef: dto.supplierRef ?? null,
          purchaseOrderId,
          issueDate,
          dueDate: billDueDate(issueDate, supplier.paymentTermDays),
          currency: settings?.currency ?? 'USD',
          notes: dto.notes ?? null,
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
          createdById: user.id,
          lines: { create: lines.map((l, i) => lineData(l, i, totals.lines[i])) },
        },
        include: BILL_DETAIL_INCLUDE,
      });
      await this.audit.log(user, 'SupplierBill', 'create', null, snapshot(bill), { entityId: bill.id, tx });
      return bill.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateBillDto, user: RequestUser): Promise<BillDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForAction(tx, id, 'edit');
      const supplierId = dto.supplierId ?? before.supplierId!;
      const supplier = await this.activeSupplier(tx, supplierId);
      const purchaseOrderId =
        dto.purchaseOrderId !== undefined
          ? await this.checkPo(tx, dto.purchaseOrderId, supplierId)
          : await this.checkPo(tx, before.purchaseOrderId, supplierId);
      const supplierRef = dto.supplierRef !== undefined ? dto.supplierRef : before.supplierRef;
      await this.assertRefFree(tx, supplierId, supplierRef, id);
      const issueDate = dto.issueDate ? parseDateOnly(dto.issueDate) : before.issueDate;

      const data: Prisma.InvoiceUncheckedUpdateInput = {
        supplierId,
        purchaseOrderId,
        supplierRef,
        issueDate,
        dueDate: billDueDate(issueDate, supplier.paymentTermDays),
      };
      if (dto.notes !== undefined) data.notes = dto.notes;

      // Lines are re-resolved when given, or when the PO link changed (old lines may not fit).
      const lineRequests: BillLineRequest[] =
        dto.lines ??
        before.lines.map((l) => ({
          purchaseOrderLineId: l.purchaseOrderLineId,
          productId: l.productId,
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountPct: l.discountPct,
          taxRateId: l.taxRateId,
        }));
      const lines = await this.resolveLines(tx, lineRequests, purchaseOrderId);
      const totals = computeTotals(lines);
      await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
      await tx.invoiceLine.createMany({
        data: lines.map((l, i) => ({ ...lineData(l, i, totals.lines[i]), invoiceId: id })),
      });
      Object.assign(data, {
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        total: totals.total,
      });
      const after = await tx.invoice.update({ where: { id }, data, include: BILL_DETAIL_INCLUDE });
      await this.audit.log(user, 'SupplierBill', 'update', snapshot(before), snapshot(after), {
        entityId: id,
        tx,
      });
    });
    return this.get(id);
  }

  /** DRAFT -> POSTED: number from the sequence, immutable afterwards. */
  async post(id: string, user: RequestUser): Promise<BillDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForAction(tx, id, 'post');
      if (before.lines.length === 0) throw new BadRequestException('The bill has no lines');
      await this.activeSupplier(tx, before.supplierId!);
      await this.assertRefFree(tx, before.supplierId!, before.supplierRef, id);
      const issue = formatDateOnly(before.issueDate);
      const number = await this.sequences.next('SUPPLIER_BILL', tx, new Date(`${issue}T12:00:00Z`));
      const after = await tx.invoice.update({
        where: { id },
        data: { number, status: 'POSTED', postedAt: new Date() },
      });
      await this.audit.log(
        user,
        'SupplierBill',
        'post',
        { status: before.status },
        { status: after.status, number, total: after.total.toFixed(2) },
        { entityId: id, tx },
      );
    });
    return this.get(id);
  }

  async cancel(id: string, user: RequestUser): Promise<BillDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForAction(tx, id, 'cancel');
      const allocations = await tx.paymentAllocation.count({ where: { invoiceId: id } });
      if (allocations > 0) {
        throw new ConflictException('A payment is allocated to this bill; it cannot be cancelled');
      }
      await tx.invoice.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.log(
        user,
        'SupplierBill',
        'cancel',
        { status: before.status },
        { status: 'CANCELLED', number: publicNumber(before.number) },
        { entityId: id, tx },
      );
    });
    return this.get(id);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private async lockForAction(tx: Tx, id: string, action: BillAction): Promise<BillDetailRow> {
    await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
    const b = await tx.invoice.findUnique({ where: { id }, include: BILL_DETAIL_INCLUDE });
    if (!b || b.type !== 'SUPPLIER_BILL') throw new NotFoundException('Supplier bill not found');
    const err = billActionError(b.status as BillStatus, action, b.amountPaid);
    if (err) throw new ConflictException(err);
    return b;
  }

  private async activeSupplier(tx: Tx, supplierId: string) {
    const s = await tx.supplier.findUnique({
      where: { id: supplierId },
      select: { isActive: true, paymentTermDays: true },
    });
    if (!s) throw new BadRequestException('Supplier not found');
    if (!s.isActive) throw new BadRequestException('This supplier is inactive');
    return s;
  }

  private async checkPo(tx: Tx, purchaseOrderId: string | null, supplierId: string): Promise<string | null> {
    if (!purchaseOrderId) return null;
    const po = await tx.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      select: { supplierId: true, status: true },
    });
    if (!po) throw new BadRequestException('Purchase order not found');
    if (po.supplierId !== supplierId) {
      throw new BadRequestException('The purchase order belongs to another supplier');
    }
    if (!BILLABLE_PO_STATUSES.includes(po.status as PoStatus)) {
      throw new ConflictException(`A purchase order in status ${po.status} cannot be billed`);
    }
    return purchaseOrderId;
  }

  /** The supplier's reference is unique per supplier among non-cancelled bills. */
  private async assertRefFree(tx: Tx, supplierId: string, ref: string | null, selfId: string | null) {
    if (!ref) return;
    const dup = await tx.invoice.findFirst({
      where: {
        type: 'SUPPLIER_BILL',
        supplierId,
        status: { not: 'CANCELLED' },
        supplierRef: { equals: ref, mode: 'insensitive' },
        ...(selfId ? { id: { not: selfId } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new ConflictException(`This supplier reference is already used on another bill (${ref})`);
  }

  private async resolveLines(
    tx: Tx,
    requests: BillLineRequest[],
    purchaseOrderId: string | null,
  ): Promise<ResolvedBillLine[]> {
    if (requests.length === 0) throw new BadRequestException('A bill needs at least one line');
    const poLineIds = requests.map((r) => r.purchaseOrderLineId).filter((v): v is string => !!v);
    const productIds = requests.map((r) => r.productId).filter((v): v is string => !!v);
    const [poLines, products, taxRates] = await Promise.all([
      poLineIds.length
        ? tx.purchaseOrderLine.findMany({
            where: { id: { in: poLineIds } },
            include: { product: { select: { name: true } } },
          })
        : Promise.resolve([]),
      productIds.length
        ? tx.product.findMany({
            where: { id: { in: productIds } },
            select: { id: true, name: true, purchasePrice: true, taxRateId: true },
          })
        : Promise.resolve([]),
      tx.taxRate.findMany({ where: { isActive: true }, select: { id: true, rate: true } }),
    ]);
    const ctx = {
      purchaseOrderId,
      poLines: new Map(
        poLines.map((l) => [
          l.id,
          {
            id: l.id,
            purchaseOrderId: l.purchaseOrderId,
            productId: l.productId,
            productName: l.product.name,
            unitFactor: l.unitFactor,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            taxRate: l.taxRate,
          },
        ]),
      ),
      products: new Map(products.map((p) => [p.id, p])),
      taxRates: new Map(taxRates.map((t) => [t.id, t.rate])),
    };
    try {
      return requests.map((r, i) => resolveBillLine(r, ctx, i));
    } catch (e) {
      if (e instanceof BillLineError) throw new BadRequestException(e.message);
      throw e;
    }
  }
}

function lineData(
  l: ResolvedBillLine,
  index: number,
  t: { lineSubtotal: Prisma.Decimal; lineTax: Prisma.Decimal; lineTotal: Prisma.Decimal },
) {
  return {
    lineNo: index + 1,
    productId: l.productId,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRateId: l.taxRateId,
    taxRate: l.taxRate,
    lineSubtotal: t.lineSubtotal,
    lineTax: t.lineTax,
    lineTotal: t.lineTotal,
    unitFactor: l.unitFactor,
    unitCost: l.unitCost,
    purchaseOrderLineId: l.purchaseOrderLineId,
  };
}
