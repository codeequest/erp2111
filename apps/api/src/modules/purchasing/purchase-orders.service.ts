import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  Paginated,
  PoDetail,
  PoListItem,
  PoLookups,
  PoProductOption,
  PoStatus,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { computeTotals, D, round4 } from '../../common/document-totals';
import {
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQueryDto,
  UpdatePurchaseOrderDto,
} from './dto/purchasing.dto';
import {
  formatDateOnly,
  parseDateOnly,
  PoAction,
  poActionError,
  PoLineError,
  PoLineRequest,
  poNextStatus,
  PoPricingProduct,
  resolvePoLine,
  ResolvedPoLine,
  todayDateOnly,
} from './po-rules';
import {
  PO_DETAIL_INCLUDE,
  PO_LIST_INCLUDE,
  poSnapshot,
  receivedAnything,
  toPoDetail,
  toPoListItem,
} from './purchase-orders.mapper';
import { PO_PDF_LABELS } from './po-pdf-labels';

type Tx = Prisma.TransactionClient;

export interface DraftPoData {
  supplierId: string;
  warehouseId?: string;
  orderDate?: string;
  expectedDate?: string | null;
  notes?: string | null;
  lines: PoLineRequest[];
}

/** Total stock per product (every warehouse, base unit). */
export async function stockByProduct(
  db: Tx | PrismaService,
  productIds?: string[],
): Promise<Map<string, Prisma.Decimal>> {
  const rows = await db.stockBalance.groupBy({
    by: ['productId'],
    where: productIds ? { productId: { in: productIds } } : undefined,
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.productId, r._sum.quantity ?? new Prisma.Decimal(0)]));
}

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async list(q: ListPurchaseOrdersQueryDto): Promise<Paginated<PoListItem>> {
    const where: Prisma.PurchaseOrderWhereInput = {};
    if (q.status) where.status = q.status;
    if (q.supplierId) where.supplierId = q.supplierId;
    if (q.from || q.to) {
      where.orderDate = {
        ...(q.from ? { gte: parseDateOnly(q.from) } : {}),
        ...(q.to ? { lte: parseDateOnly(q.to) } : {}),
      };
    }
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ number: contains }, { supplier: { name: contains } }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: [{ orderDate: 'desc' }, { number: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: PO_LIST_INCLUDE,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { items: rows.map(toPoListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async get(id: string): Promise<PoDetail> {
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id }, include: PO_DETAIL_INCLUDE });
    if (!po) throw new NotFoundException('Purchase order not found');
    return toPoDetail(po);
  }

  async lookups(): Promise<PoLookups> {
    const [suppliers, warehouses] = await Promise.all([
      this.prisma.supplier.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      this.prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
        select: { id: true, code: true, name: true, isDefault: true },
      }),
    ]);
    return { suppliers, warehouses };
  }

  async productOptions(search?: string | null): Promise<PoProductOption[]> {
    const where: Prisma.ProductWhereInput = { isActive: true };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [{ name: contains }, { sku: contains }, { barcode: contains }];
    }
    const products = await this.prisma.product.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 20,
      include: {
        baseUnit: { select: { id: true, code: true, name: true } },
        taxRate: { select: { rate: true } },
        units: {
          where: { forPurchase: true },
          include: { unit: { select: { id: true, code: true, name: true } } },
          orderBy: { factor: 'asc' },
        },
      },
    });
    const stock = await stockByProduct(
      this.prisma,
      products.map((p) => p.id),
    );
    return products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      baseUnit: p.baseUnit,
      taxRate: (p.taxRate?.rate ?? D(0)).toString(),
      units: [
        { ...p.baseUnit, factor: '1', unitPrice: p.purchasePrice.toString(), isBase: true },
        ...p.units
          .filter((u) => u.unitId !== p.baseUnitId)
          .map((u) => ({
            ...u.unit,
            factor: u.factor.toString(),
            unitPrice: round4(p.purchasePrice.mul(u.factor)).toString(),
            isBase: false,
          })),
      ],
      stockOnHand: (stock.get(p.id) ?? D(0)).toString(),
      minStock: p.minStock.toString(),
    }));
  }

  // ── Write ─────────────────────────────────────────────────────────────────

  async create(dto: CreatePurchaseOrderDto, user: RequestUser): Promise<PoDetail> {
    const id = await this.prisma.$transaction((tx) => this.createDraftInTx(tx, dto, user));
    return this.get(id);
  }

  /** Creates a draft PO inside `tx` (number, lines, totals, audit). Returns its id. */
  async createDraftInTx(tx: Tx, data: DraftPoData, user: RequestUser): Promise<string> {
    await this.assertSupplierActive(tx, data.supplierId);
    const warehouseId = await this.resolveWarehouse(tx, data.warehouseId);
    const orderDate = data.orderDate ?? todayDateOnly();
    const lines = await this.resolveLines(tx, data.lines);
    const totals = computeTotals(lines);

    // Noon UTC so the sequence year is the order date's year in any server time zone.
    const number = await this.sequences.next('PURCHASE_ORDER', tx, new Date(`${orderDate}T12:00:00Z`));
    const po = await tx.purchaseOrder.create({
      data: {
        number,
        supplierId: data.supplierId,
        warehouseId,
        status: 'DRAFT',
        orderDate: parseDateOnly(orderDate),
        expectedDate: data.expectedDate ? parseDateOnly(data.expectedDate) : null,
        notes: data.notes ?? null,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        total: totals.total,
        createdById: user.id,
        lines: { create: lines.map((l, i) => lineData(l, i, totals.lines[i].lineTotal)) },
      },
      include: PO_DETAIL_INCLUDE,
    });
    await this.audit.log(user, 'PurchaseOrder', 'create', null, poSnapshot(po), { entityId: po.id, tx });
    return po.id;
  }

  async update(id: string, dto: UpdatePurchaseOrderDto, user: RequestUser): Promise<PoDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForAction(tx, id, 'edit');
      const data: Prisma.PurchaseOrderUncheckedUpdateInput = {};
      if (dto.supplierId !== undefined && dto.supplierId !== before.supplierId) {
        await this.assertSupplierActive(tx, dto.supplierId);
        data.supplierId = dto.supplierId;
      }
      if (dto.warehouseId !== undefined && dto.warehouseId !== before.warehouseId) {
        data.warehouseId = await this.resolveWarehouse(tx, dto.warehouseId);
      }
      if (dto.orderDate !== undefined) data.orderDate = parseDateOnly(dto.orderDate);
      if (dto.expectedDate !== undefined) {
        data.expectedDate = dto.expectedDate ? parseDateOnly(dto.expectedDate) : null;
      }
      if (dto.notes !== undefined) data.notes = dto.notes;
      if (dto.lines !== undefined) {
        const lines = await this.resolveLines(tx, dto.lines);
        const totals = computeTotals(lines);
        await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderLine.createMany({
          data: lines.map((l, i) => ({
            ...lineData(l, i, totals.lines[i].lineTotal),
            purchaseOrderId: id,
          })),
        });
        Object.assign(data, {
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
        });
      }
      const after = await tx.purchaseOrder.update({ where: { id }, data, include: PO_DETAIL_INCLUDE });
      await this.audit.log(user, 'PurchaseOrder', 'update', poSnapshot(before), poSnapshot(after), {
        entityId: id,
        tx,
      });
    });
    return this.get(id);
  }

  confirm(id: string, user: RequestUser): Promise<PoDetail> {
    return this.changeStatus(id, 'confirm', user);
  }

  cancel(id: string, user: RequestUser): Promise<PoDetail> {
    return this.changeStatus(id, 'cancel', user);
  }

  private async changeStatus(id: string, action: 'confirm' | 'cancel', user: RequestUser): Promise<PoDetail> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForAction(tx, id, action);
      if (action === 'confirm') {
        if (before.lines.length === 0) throw new BadRequestException('The purchase order has no lines');
        await this.assertSupplierActive(tx, before.supplierId);
      }
      const status = poNextStatus(before.status as PoStatus, action);
      const after = await tx.purchaseOrder.update({
        where: { id },
        data: { status, ...(action === 'confirm' ? { confirmedAt: new Date() } : {}) },
        include: PO_DETAIL_INCLUDE,
      });
      await this.audit.log(
        user,
        'PurchaseOrder',
        action,
        { status: before.status },
        { status: after.status, number: after.number, total: after.total.toFixed(2) },
        { entityId: id, tx },
      );
    });
    return this.get(id);
  }

  // ── PDF ───────────────────────────────────────────────────────────────────

  async pdfFile(id: string, lang: 'en' | 'fr' | 'ar' = 'en'): Promise<{ buffer: Buffer; filename: string }> {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        ...PO_DETAIL_INCLUDE,
        supplier: true,
        warehouse: { select: { id: true, code: true, name: true } },
      },
    });
    if (!po) throw new NotFoundException('Purchase order not found');
    const settings = await this.prisma.companySettings.findUnique({
      where: { id: 1 },
      select: { currency: true },
    });
    const currency = settings?.currency ?? '';
    // The built-in PDF font cannot print Arabic: Arabic users get the French document.
    const L = PO_PDF_LABELS[lang === 'en' ? 'en' : 'fr'];
    const detail = toPoDetail(po);
    const money = (v: string) => `${v}${currency ? ` ${currency}` : ''}`;

    const buffer = await this.pdf.businessDocument(
      {
        title: L.title,
        number: po.number,
        date: formatDateOnly(po.orderDate),
        numberLabel: L.number,
        dateLabel: L.date,
        fields: [
          { label: L.status, value: L.statuses[po.status] },
          ...(po.expectedDate ? [{ label: L.expectedDate, value: formatDateOnly(po.expectedDate) }] : []),
          { label: L.deliverTo, value: `${po.warehouse.code} - ${po.warehouse.name}` },
          ...(po.supplier.paymentTermDays > 0
            ? [{ label: L.paymentTerms, value: L.days(po.supplier.paymentTermDays) }]
            : []),
        ],
        partner: {
          label: L.supplier,
          name: po.supplier.name,
          lines: [
            po.supplier.code,
            po.supplier.address,
            po.supplier.phone,
            po.supplier.email,
            po.supplier.taxId ? `${L.taxId}: ${po.supplier.taxId}` : null,
          ],
        },
        columns: [
          { key: 'no', header: '#', width: 4, align: 'right' },
          { key: 'sku', header: L.sku, width: 12 },
          { key: 'name', header: L.description, width: 30 },
          { key: 'unit', header: L.unit, width: 7 },
          { key: 'qty', header: L.qty, width: 9, align: 'right' },
          { key: 'price', header: L.unitPrice, width: 11, align: 'right' },
          { key: 'disc', header: L.discount, width: 7, align: 'right' },
          { key: 'tax', header: L.tax, width: 7, align: 'right' },
          { key: 'total', header: L.lineTotal, width: 13, align: 'right' },
        ],
        rows: detail.lines.map((l) => ({
          no: l.lineNo,
          sku: l.product.sku,
          name: l.product.name,
          unit: l.unit.code,
          qty: D(l.quantity).toString(),
          price: D(l.unitPrice).toFixed(2),
          disc: D(l.discountPct).gt(0) ? `${D(l.discountPct).toString()}%` : '',
          tax: `${D(l.taxRate).toString()}%`,
          total: l.lineSubtotal,
        })),
        totals: [
          { label: L.subtotal, value: money(detail.subtotal) },
          { label: L.taxTotal, value: money(detail.taxTotal) },
          { label: L.total, value: money(detail.total), bold: true },
        ],
        notesLabel: L.notes,
        notes: po.notes,
      },
      { labels: { page: L.page, taxId: L.taxId } },
    );
    return { buffer, filename: `${po.number}.pdf` };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Locks the PO row (FOR UPDATE) and checks that `action` is allowed. */
  private async lockForAction(tx: Tx, id: string, action: PoAction) {
    await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: PO_DETAIL_INCLUDE });
    if (!po) throw new NotFoundException('Purchase order not found');
    const err = poActionError(po.status as PoStatus, action, receivedAnything(po));
    if (err) throw new ConflictException(err);
    return po;
  }

  private async assertSupplierActive(tx: Tx, supplierId: string) {
    const s = await tx.supplier.findUnique({ where: { id: supplierId }, select: { isActive: true } });
    if (!s) throw new BadRequestException('Supplier not found');
    if (!s.isActive) throw new BadRequestException('This supplier is inactive');
  }

  private async resolveWarehouse(tx: Tx, warehouseId?: string): Promise<string> {
    if (warehouseId) {
      const w = await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { isActive: true } });
      if (!w) throw new BadRequestException('Warehouse not found');
      if (!w.isActive) throw new BadRequestException('This warehouse is inactive');
      return warehouseId;
    }
    const def = await tx.warehouse.findFirst({
      where: { isActive: true },
      orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
      select: { id: true },
    });
    if (!def) throw new BadRequestException('No active warehouse: create one first');
    return def.id;
  }

  private async resolveLines(tx: Tx, requests: PoLineRequest[]): Promise<ResolvedPoLine[]> {
    if (requests.length === 0) throw new BadRequestException('A purchase order needs at least one line');
    const ids = [...new Set(requests.map((r) => r.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: ids } },
      include: { taxRate: { select: { rate: true } }, units: { where: { forPurchase: true } } },
    });
    const byId = new Map<string, PoPricingProduct>(
      products.map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          isActive: p.isActive,
          baseUnitId: p.baseUnitId,
          purchasePrice: p.purchasePrice,
          taxRate: p.taxRate?.rate ?? null,
          purchaseUnits: p.units.map((u) => ({ unitId: u.unitId, factor: u.factor })),
        },
      ]),
    );
    try {
      return requests.map((r) => resolvePoLine(r, byId.get(r.productId)));
    } catch (e) {
      if (e instanceof PoLineError) throw new BadRequestException(e.message);
      throw e;
    }
  }
}

function lineData(l: ResolvedPoLine, index: number, lineTotal: Prisma.Decimal) {
  return {
    lineNo: index + 1,
    productId: l.productId,
    unitId: l.unitId,
    unitFactor: l.unitFactor,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRate: l.taxRate,
    lineTotal,
  };
}
