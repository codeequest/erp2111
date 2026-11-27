import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  Paginated,
  SalesConfirmError,
  SalesOrderDetail,
  SalesOrderListItem,
  SalesOrderLookups,
  SalesProductOption,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { D, DocumentDiscount, round2 } from '../../common/document-totals';
import { customerBalances } from './customers.service';
import {
  ConfirmOrderDto,
  CreateQuotationDto,
  ListOrdersQueryDto,
  ProductOptionsQueryDto,
  QuotationLineDto,
  UpdateQuotationDto,
} from './dto/sales.dto';
import {
  canTransition,
  checkCredit,
  currentUnitCost,
  defaultUnitPrice,
  documentTotals,
  findShortages,
  lineMargin,
  percentOf,
  PricedLineInput,
  stripCosts,
} from './sales-rules';
import { buildSalesOrderPdf, PdfLang } from './sales-pdf';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

const DETAIL_INCLUDE = {
  customer: true,
  warehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, sku: true, name: true } },
      unit: { select: { id: true, code: true, name: true } },
    },
  },
  deliveries: { select: { id: true, number: true, deliveredAt: true }, orderBy: { deliveredAt: 'asc' } },
} satisfies Prisma.SalesOrderInclude;

export type OrderWithDetail = Prisma.SalesOrderGetPayload<{ include: typeof DETAIL_INCLUDE }>;

interface ResolvedLine extends PricedLineInput {
  productId: string;
  unitId: string;
}

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const parseDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todayUtc = () => parseDate(new Date().toISOString().slice(0, 10));

function discountOf(type: 'PERCENT' | 'AMOUNT' | null | undefined, value: Dec): DocumentDiscount | null {
  return type ? { type, value } : null;
}

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async findAll(q: ListOrdersQueryDto): Promise<Paginated<SalesOrderListItem>> {
    const where: Prisma.SalesOrderWhereInput = {};
    if (q.kind === 'quotation') where.confirmedAt = null;
    if (q.kind === 'order') where.confirmedAt = { not: null };
    if (q.status) where.status = q.status;
    if (q.customerId) where.customerId = q.customerId;
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { number: contains },
        { quotationNo: contains },
        { customer: { name: contains } },
        { customer: { code: contains } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where,
        orderBy: [{ [q.sort]: q.order }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          customer: { select: { id: true, code: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          _count: { select: { lines: true } },
        },
      }),
      this.prisma.salesOrder.count({ where }),
    ]);
    return {
      items: rows.map((o) => ({
        id: o.id,
        number: o.number,
        quotationNo: o.quotationNo,
        status: o.status,
        customer: o.customer,
        warehouse: o.warehouse,
        orderDate: dateOnly(o.orderDate)!,
        validUntil: dateOnly(o.validUntil),
        confirmedAt: o.confirmedAt?.toISOString() ?? null,
        total: o.total.toFixed(2),
        lineCount: o._count.lines,
        createdAt: o.createdAt.toISOString(),
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, user: RequestUser, db: Db = this.prisma): Promise<SalesOrderDetail> {
    const order = await this.load(db, id);
    const [balances, invoiceCount] = await Promise.all([
      customerBalances(db, [order.customerId]),
      db.invoice.count({ where: { salesOrderId: id, status: { not: 'CANCELLED' } } }),
    ]);
    return toDetail(order, user, balances.get(order.customerId) ?? ZERO, invoiceCount > 0);
  }

  async lookups(): Promise<SalesOrderLookups> {
    const [warehouses, company] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
        select: { id: true, code: true, name: true, isDefault: true },
      }),
      this.prisma.companySettings.findUnique({ where: { id: 1 } }),
    ]);
    return {
      warehouses,
      currency: company?.currency ?? 'USD',
      allowNegativeStock: company?.allowNegativeStock ?? false,
    };
  }

  async productOptions(q: ProductOptionsQueryDto): Promise<SalesProductOption[]> {
    const where: Prisma.ProductWhereInput = { isActive: true };
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ name: contains }, { sku: contains }, { barcode: contains }, { units: { some: { barcode: q.search } } }];
    }
    const [products, company] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { name: 'asc' },
        take: 20,
        include: {
          baseUnit: { select: { id: true, code: true, name: true } },
          taxRate: { select: { rate: true } },
          units: {
            where: { forSale: true },
            include: { unit: { select: { id: true, code: true, name: true } } },
            orderBy: { factor: 'asc' },
          },
          stockBalances: q.warehouseId ? { where: { warehouseId: q.warehouseId } } : false,
        },
      }),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, include: { defaultTaxRate: true } }),
    ]);
    const defaultTax = company?.defaultTaxRate?.rate ?? ZERO;
    return products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      salePrice: p.salePrice.toString(),
      taxRate: (p.taxRate?.rate ?? defaultTax).toFixed(2),
      baseUnit: p.baseUnit,
      units: [
        { ...p.baseUnit, factor: '1', price: defaultUnitPrice(p.salePrice, D(1)).toString() },
        ...p.units
          .filter((u) => u.unitId !== p.baseUnitId)
          .map((u) => ({ ...u.unit, factor: u.factor.toString(), price: defaultUnitPrice(p.salePrice, u.factor).toString() })),
      ],
      onHand: (p.stockBalances?.[0]?.quantity ?? ZERO).toString(),
    }));
  }

  // ── Quotations ────────────────────────────────────────────────────────────

  async create(dto: CreateQuotationDto, user: RequestUser): Promise<SalesOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertCustomerActive(tx, dto.customerId);
      const warehouseId = await this.resolveWarehouse(tx, dto.warehouseId);
      const lines = await this.resolveLines(tx, dto.lines);
      const orderDate = dto.orderDate ? parseDate(dto.orderDate) : todayUtc();
      const discountValue = D(dto.discountValue ?? 0);
      const discountType = dto.discountType ?? null;
      this.assertDiscount(discountType, discountValue);
      const totals = documentTotals(lines, discountOf(discountType, discountValue));

      const number = await this.sequences.next('QUOTATION', tx, orderDate);
      const order = await tx.salesOrder.create({
        data: {
          number,
          quotationNo: number,
          customerId: dto.customerId,
          warehouseId,
          status: 'QUOTATION',
          orderDate,
          validUntil: dto.validUntil ? parseDate(dto.validUntil) : null,
          discountType,
          discountValue: discountType ? discountValue : ZERO,
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
          notes: dto.notes ?? null,
          createdById: user.id,
          lines: { create: lines.map((l, i) => lineData(l, i, totals.lines[i].lineTotal)) },
        },
      });
      await this.audit.log(user, 'SalesOrder', 'create', null, await this.snapshot(tx, order.id), {
        entityId: order.id,
        tx,
      });
      return this.findOne(order.id, user, tx);
    });
  }

  async update(id: string, dto: UpdateQuotationDto, user: RequestUser): Promise<SalesOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const order = await this.load(tx, id);
      if (!canTransition(order.status, 'edit')) {
        throw new ConflictException('Only a quotation can be modified; a confirmed order is immutable');
      }
      const before = await this.snapshot(tx, id);
      if (dto.customerId && dto.customerId !== order.customerId) await this.assertCustomerActive(tx, dto.customerId);
      const warehouseId =
        dto.warehouseId && dto.warehouseId !== order.warehouseId
          ? await this.resolveWarehouse(tx, dto.warehouseId)
          : order.warehouseId;

      const lines: ResolvedLine[] = dto.lines
        ? await this.resolveLines(tx, dto.lines)
        : order.lines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            taxRate: l.taxRate,
            unitFactor: l.unitFactor,
            unitCost: l.unitCost,
          }));
      const discountType = dto.discountType !== undefined ? dto.discountType : order.discountType;
      const discountValue = dto.discountValue !== undefined ? D(dto.discountValue) : order.discountValue;
      this.assertDiscount(discountType, discountValue);
      const totals = documentTotals(lines, discountOf(discountType, discountValue));

      if (dto.lines) {
        await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
        await tx.salesOrderLine.createMany({
          data: lines.map((l, i) => ({ ...lineData(l, i, totals.lines[i].lineTotal), salesOrderId: id })),
        });
      }
      await tx.salesOrder.update({
        where: { id },
        data: {
          customerId: dto.customerId ?? order.customerId,
          warehouseId,
          orderDate: dto.orderDate ? parseDate(dto.orderDate) : undefined,
          validUntil: dto.validUntil !== undefined ? (dto.validUntil ? parseDate(dto.validUntil) : null) : undefined,
          discountType,
          discountValue: discountType ? discountValue : ZERO,
          notes: dto.notes !== undefined ? dto.notes : undefined,
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
        },
      });
      await this.audit.log(user, 'SalesOrder', 'update', before, await this.snapshot(tx, id), { entityId: id, tx });
      return this.findOne(id, user, tx);
    });
  }

  // ── Status changes ────────────────────────────────────────────────────────

  async confirm(id: string, dto: ConfirmOrderDto, user: RequestUser): Promise<SalesOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const order = await this.load(tx, id);
      if (!canTransition(order.status, 'confirm')) {
        throw new ConflictException(`A ${order.status.toLowerCase()} order cannot be confirmed`);
      }
      if (!order.customer.isActive) throw new ConflictException('The customer is inactive');
      if (!order.lines.length) throw new ConflictException('The quotation has no lines');

      const company = await tx.companySettings.findUnique({ where: { id: 1 } });
      if (!company?.allowNegativeStock) {
        const productIds = [...new Set(order.lines.map((l) => l.productId))];
        const available = await this.availableStock(tx, order.warehouseId, productIds, id);
        const units = await tx.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, baseUnit: { select: { code: true } } },
        });
        const baseCode = new Map(units.map((u) => [u.id, u.baseUnit.code]));
        const shortages = findShortages(
          order.lines.map((l) => ({
            productId: l.productId,
            sku: l.product.sku,
            name: l.product.name,
            unitCode: baseCode.get(l.productId) ?? l.unit.code,
            quantity: l.quantity,
            unitFactor: l.unitFactor,
          })),
          available,
        );
        if (shortages.length) {
          const body: SalesConfirmError = {
            statusCode: 409,
            code: 'INSUFFICIENT_STOCK',
            message: 'Not enough stock in the warehouse to confirm this order',
            shortages,
          };
          throw new ConflictException(body);
        }
      }

      const balance = (await customerBalances(tx, [order.customerId])).get(order.customerId) ?? ZERO;
      const credit = checkCredit(order.customer.creditLimit, balance, order.total);
      const canOverride = user.permissions.has('sales.credit.override');
      let creditOverride = false;
      if (credit) {
        if (!dto.override) {
          const body: SalesConfirmError = {
            statusCode: 409,
            code: 'CREDIT_LIMIT_EXCEEDED',
            message: 'The order would take the customer above the credit limit',
            credit,
            canOverride,
          };
          throw new ConflictException(body);
        }
        if (!canOverride) {
          throw new ForbiddenException('Confirming above the credit limit requires sales.credit.override');
        }
        creditOverride = true;
      }

      const before = await this.snapshot(tx, id);
      const number = await this.sequences.next('SALES_ORDER', tx);
      await tx.salesOrder.update({
        where: { id },
        data: { status: 'CONFIRMED', number, confirmedAt: new Date(), creditOverride },
      });
      await this.audit.log(
        user,
        'SalesOrder',
        'confirm',
        before,
        { ...(await this.snapshot(tx, id)), ...(credit ? { creditCheck: { ...credit } } : {}) },
        { entityId: id, tx },
      );
      return this.findOne(id, user, tx);
    });
  }

  async cancel(id: string, user: RequestUser): Promise<SalesOrderDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const order = await this.load(tx, id);
      const invoices = await tx.invoice.count({ where: { salesOrderId: id, status: { not: 'CANCELLED' } } });
      const hasDeliveries = order.deliveries.length > 0 || order.lines.some((l) => l.deliveredQty.gt(0));
      if (!canTransition(order.status, 'cancel', { hasDeliveries, hasInvoices: invoices > 0 })) {
        throw new ConflictException(
          order.status === 'CANCELLED'
            ? 'The order is already cancelled'
            : 'Only a quotation or an order without delivery nor invoice can be cancelled',
        );
      }
      const before = await this.snapshot(tx, id);
      await tx.salesOrder.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.log(user, 'SalesOrder', 'cancel', before, await this.snapshot(tx, id), { entityId: id, tx });
      return this.findOne(id, user, tx);
    });
  }

  async pdfFile(id: string, lang: PdfLang): Promise<{ buffer: Buffer; filename: string }> {
    const order = await this.load(this.prisma, id);
    const company = await this.prisma.companySettings.findUnique({ where: { id: 1 } });
    const spec = buildSalesOrderPdf(order, company?.currency ?? 'USD', lang);
    const buffer = await this.pdf.businessDocument(spec, { labels: spec.pageLabels, rtl: lang === 'ar' });
    return { buffer, filename: `${order.number}.pdf` };
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private async load(db: Db, id: string): Promise<OrderWithDetail> {
    const order = await db.salesOrder.findUnique({ where: { id }, include: DETAIL_INCLUDE });
    if (!order) throw new NotFoundException('Sales order not found');
    return order;
  }

  /** Serialises concurrent edits / confirmations of the same order. */
  private async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${id}::uuid FOR UPDATE`;
  }

  /**
   * Base quantity available per product in the warehouse: on hand minus what the other open
   * orders (CONFIRMED / PARTIALLY_DELIVERED) of that warehouse still have to deliver.
   */
  async availableStock(db: Db, warehouseId: string, productIds: string[], excludeOrderId?: string) {
    const [balances, reserved] = await Promise.all([
      db.stockBalance.findMany({ where: { warehouseId, productId: { in: productIds } } }),
      db.salesOrderLine.findMany({
        where: {
          productId: { in: productIds },
          salesOrder: {
            warehouseId,
            status: { in: ['CONFIRMED', 'PARTIALLY_DELIVERED'] },
            ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
          },
        },
        select: { productId: true, quantity: true, deliveredQty: true, unitFactor: true },
      }),
    ]);
    const map = new Map<string, Dec>(productIds.map((p) => [p, ZERO]));
    for (const b of balances) map.set(b.productId, b.quantity);
    for (const r of reserved) {
      const left = r.quantity.sub(r.deliveredQty);
      if (left.gt(0)) map.set(r.productId, (map.get(r.productId) ?? ZERO).sub(left.mul(r.unitFactor)));
    }
    return map;
  }

  private async assertCustomerActive(db: Db, customerId: string) {
    const c = await db.customer.findUnique({ where: { id: customerId }, select: { isActive: true } });
    if (!c) throw new BadRequestException('Unknown customer');
    if (!c.isActive) throw new BadRequestException('The customer is inactive');
  }

  private async resolveWarehouse(db: Db, warehouseId?: string): Promise<string> {
    if (warehouseId) {
      const w = await db.warehouse.findUnique({ where: { id: warehouseId }, select: { isActive: true } });
      if (!w) throw new BadRequestException('Unknown warehouse');
      if (!w.isActive) throw new BadRequestException('The warehouse is inactive');
      return warehouseId;
    }
    const def =
      (await db.warehouse.findFirst({ where: { isDefault: true, isActive: true }, select: { id: true } })) ??
      (await db.warehouse.findFirst({ where: { isActive: true }, orderBy: { code: 'asc' }, select: { id: true } }));
    if (!def) throw new BadRequestException('No active warehouse');
    return def.id;
  }

  private assertDiscount(type: 'PERCENT' | 'AMOUNT' | null | undefined, value: Dec) {
    if (type === 'PERCENT' && value.gt(100)) {
      throw new BadRequestException('A percentage discount cannot exceed 100');
    }
  }

  /** Validates products / units and fills default price, tax % and current cost. */
  async resolveLines(db: Db, input: QuotationLineDto[]): Promise<ResolvedLine[]> {
    const ids = [...new Set(input.map((l) => l.productId))];
    const [products, company] = await Promise.all([
      db.product.findMany({
        where: { id: { in: ids } },
        include: { taxRate: { select: { rate: true } }, units: { where: { forSale: true } } },
      }),
      db.companySettings.findUnique({ where: { id: 1 }, include: { defaultTaxRate: true } }),
    ]);
    const byId = new Map(products.map((p) => [p.id, p]));
    const defaultTax = company?.defaultTaxRate?.rate ?? ZERO;
    const errors: string[] = [];
    const out: ResolvedLine[] = [];
    input.forEach((l, i) => {
      const p = byId.get(l.productId);
      const n = i + 1;
      if (!p) return errors.push(`line ${n}: unknown product`);
      if (!p.isActive) return errors.push(`line ${n}: product ${p.sku} is inactive`);
      const quantity = D(l.quantity);
      if (quantity.lte(0)) return errors.push(`line ${n}: quantity must be greater than 0`);
      let unitId = p.baseUnitId;
      let factor = D(1);
      if (l.unitId && l.unitId !== p.baseUnitId) {
        const pu = p.units.find((u) => u.unitId === l.unitId);
        if (!pu) return errors.push(`line ${n}: unit not sold for product ${p.sku}`);
        unitId = pu.unitId;
        factor = pu.factor;
      }
      out.push({
        productId: p.id,
        unitId,
        unitFactor: factor,
        quantity,
        unitPrice: l.unitPrice !== undefined ? D(l.unitPrice) : defaultUnitPrice(p.salePrice, factor),
        discountPct: D(l.discountPct ?? 0),
        taxRate: p.taxRate?.rate ?? defaultTax,
        unitCost: currentUnitCost(p.averageCost, p.purchasePrice),
      });
    });
    if (errors.length) throw new BadRequestException(errors);
    return out;
  }

  private async snapshot(db: Db, id: string): Promise<Prisma.InputJsonObject> {
    const o = await this.load(db, id);
    return {
      number: o.number,
      quotationNo: o.quotationNo,
      status: o.status,
      customerId: o.customerId,
      warehouseId: o.warehouseId,
      orderDate: dateOnly(o.orderDate),
      validUntil: dateOnly(o.validUntil),
      discountType: o.discountType,
      discountValue: o.discountValue.toString(),
      subtotal: o.subtotal.toString(),
      discountTotal: o.discountTotal.toString(),
      taxTotal: o.taxTotal.toString(),
      total: o.total.toString(),
      notes: o.notes,
      confirmedAt: o.confirmedAt?.toISOString() ?? null,
      creditOverride: o.creditOverride,
      lines: o.lines.map((l) => ({
        lineNo: l.lineNo,
        productId: l.productId,
        sku: l.product.sku,
        unitId: l.unitId,
        unitFactor: l.unitFactor.toString(),
        quantity: l.quantity.toString(),
        unitPrice: l.unitPrice.toString(),
        discountPct: l.discountPct.toString(),
        taxRate: l.taxRate.toString(),
        lineTotal: l.lineTotal.toString(),
      })),
    };
  }
}

function lineData(l: ResolvedLine, i: number, lineTotal: Dec) {
  return {
    lineNo: i + 1,
    productId: l.productId,
    unitId: l.unitId,
    unitFactor: l.unitFactor,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRate: l.taxRate,
    lineTotal,
    unitCost: l.unitCost,
  };
}

/** Builds the API detail; cost and margin fields only with inventory.cost.view. Exported for tests. */
export function toDetail(
  o: OrderWithDetail,
  user: RequestUser,
  balance: Dec,
  hasInvoices: boolean,
): SalesOrderDetail {
  const priced: PricedLineInput[] = o.lines.map((l) => ({
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRate: l.taxRate,
    unitFactor: l.unitFactor,
    unitCost: l.unitCost,
  }));
  const totals = documentTotals(priced, discountOf(o.discountType, o.discountValue));
  let costTotal = ZERO;
  const lines = o.lines.map((l, i) => {
    const t = totals.lines[i];
    const net = t.lineSubtotal.sub(t.docDiscount);
    const m = lineMargin(priced[i], net);
    costTotal = costTotal.add(m.lineCost);
    return {
      id: l.id,
      lineNo: l.lineNo,
      product: l.product,
      unit: l.unit,
      unitFactor: l.unitFactor.toString(),
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toFixed(2),
      taxRate: l.taxRate.toFixed(2),
      lineSubtotal: t.lineSubtotal.toFixed(2),
      docDiscount: t.docDiscount.toFixed(2),
      lineTax: t.lineTax.toFixed(2),
      lineTotal: l.lineTotal.toFixed(2),
      deliveredQty: l.deliveredQty.toString(),
      unitCost: l.unitCost.toString(),
      lineCost: m.lineCost.toFixed(2),
      margin: m.margin.toFixed(2),
      marginPercent: m.marginPercent?.toFixed(2) ?? null,
    };
  });
  // Net sale excl. tax = total - tax (= subtotal after line discounts - document discount)
  const netTotal = round2(o.total.sub(o.taxTotal));
  const marginTotal = netTotal.sub(costTotal);
  const has = (p: Parameters<RequestUser['permissions']['has']>[0]) => user.permissions.has(p);
  const hasDeliveries = o.deliveries.length > 0 || o.lines.some((l) => l.deliveredQty.gt(0));

  const detail: SalesOrderDetail = {
    id: o.id,
    number: o.number,
    quotationNo: o.quotationNo,
    status: o.status,
    customer: {
      id: o.customer.id,
      code: o.customer.code,
      name: o.customer.name,
      creditLimit: o.customer.creditLimit?.toFixed(2) ?? null,
      balance: balance.toFixed(2),
      email: o.customer.email,
      phone: o.customer.phone,
      address: o.customer.address,
    },
    warehouse: o.warehouse,
    orderDate: dateOnly(o.orderDate)!,
    validUntil: dateOnly(o.validUntil),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    discountType: o.discountType,
    discountValue: o.discountValue.toString(),
    subtotal: o.subtotal.toFixed(2),
    discountTotal: o.discountTotal.toFixed(2),
    taxTotal: o.taxTotal.toFixed(2),
    total: o.total.toFixed(2),
    notes: o.notes,
    creditOverride: o.creditOverride,
    createdBy: o.createdBy,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    lines,
    deliveries: o.deliveries.map((d) => ({ id: d.id, number: d.number, deliveredAt: d.deliveredAt.toISOString() })),
    netTotal: netTotal.toFixed(2),
    costTotal: costTotal.toFixed(2),
    marginTotal: marginTotal.toFixed(2),
    marginPercent: percentOf(marginTotal, netTotal)?.toFixed(2) ?? null,
    can: {
      edit: canTransition(o.status, 'edit') && has('sales.order.write'),
      confirm: canTransition(o.status, 'confirm') && has('sales.order.confirm'),
      cancel: canTransition(o.status, 'cancel', { hasDeliveries, hasInvoices }) && has('sales.order.confirm'),
      overrideCredit: has('sales.credit.override'),
    },
  };
  return has('inventory.cost.view') ? detail : stripCosts(detail);
}
