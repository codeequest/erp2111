import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DeliveryError, DnDetail, DnListItem, DnOrderPrefill, Paginated } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { PdfService } from '../../core/services/pdf.service';
import { RequestUser } from '../../common/types/request-user';
import { D, round2 } from '../../common/document-totals';
import { StockService } from '../inventory/stock.service';
import { CreateDeliveryDto, ListDocsQueryDto } from './dto/deliveries.dto';
import {
  checkQuantities,
  DELIVERABLE_STATUSES,
  orderStatusFromLines,
  remainingToDeliver,
  toBase,
} from './deliveries-rules';
import { buildDeliveryPdf } from './deliveries-pdf';
import type { PdfLang } from './sales-pdf';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

const UNIT = { select: { id: true, code: true, name: true } } as const;

/** Delivery + its order's customer (Delivery has no customer column). */
const DN_QUERY_INCLUDE = {
  salesOrder: { select: { id: true, number: true, status: true, customer: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true, baseUnit: UNIT } },
      salesOrderLine: { select: { lineNo: true, unitFactor: true, unit: UNIT } },
    },
  },
} satisfies Prisma.DeliveryInclude;

export type DeliveryWithDetail = Prisma.DeliveryGetPayload<{ include: typeof DN_QUERY_INCLUDE }>;

/** 'YYYY-MM-DD' -> now when it is today, else noon UTC of that day. */
export function docDateTime(day?: string): Date {
  const now = new Date();
  if (!day || day === now.toISOString().slice(0, 10)) return now;
  return new Date(`${day}T12:00:00.000Z`);
}

export function dateRange(from?: string | null, to?: string | null) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
    ...(to ? { lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) } : {}),
  };
}

export function deliveryError(
  status: 409 | 422,
  code: DeliveryError['code'],
  message: string,
  lines?: DeliveryError['lines'],
) {
  const body: DeliveryError = { statusCode: status, code, message, ...(lines ? { lines } : {}) };
  return status === 409 ? new ConflictException(body) : new UnprocessableEntityException(body);
}

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly pdf: PdfService,
    private readonly stock: StockService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async findAll(q: ListDocsQueryDto): Promise<Paginated<DnListItem>> {
    const where: Prisma.DeliveryWhereInput = {};
    if (q.salesOrderId) where.salesOrderId = q.salesOrderId;
    if (q.customerId) where.salesOrder = { customerId: q.customerId };
    const range = dateRange(q.from, q.to);
    if (range) where.deliveredAt = range;
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { number: contains },
        { salesOrder: { number: contains } },
        { salesOrder: { customer: { name: contains } } },
        { salesOrder: { customer: { code: contains } } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.delivery.findMany({
        where,
        orderBy: [{ deliveredAt: 'desc' }, { number: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          salesOrder: {
            select: { id: true, number: true, status: true, customer: { select: { id: true, code: true, name: true } } },
          },
          warehouse: { select: { id: true, code: true, name: true } },
          createdBy: { select: { id: true, fullName: true } },
          _count: { select: { lines: true } },
        },
      }),
      this.prisma.delivery.count({ where }),
    ]);
    return {
      items: rows.map((d) => ({
        id: d.id,
        number: d.number,
        deliveredAt: d.deliveredAt.toISOString(),
        salesOrder: { id: d.salesOrder.id, number: d.salesOrder.number, status: d.salesOrder.status },
        customer: d.salesOrder.customer,
        warehouse: d.warehouse,
        lineCount: d._count.lines,
        createdBy: d.createdBy,
        createdAt: d.createdAt.toISOString(),
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, user: RequestUser, db: Db = this.prisma): Promise<DnDetail> {
    return toDnDetail(await this.load(db, id), user);
  }

  async prefill(salesOrderId: string): Promise<DnOrderPrefill> {
    const order = await this.prisma.salesOrder.findUnique({
      where: { id: salesOrderId },
      include: {
        customer: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: {
            product: { select: { id: true, sku: true, name: true, baseUnit: UNIT } },
            unit: UNIT,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Sales order not found');
    const [balances, company] = await Promise.all([
      this.stock.balances([...new Set(order.lines.map((l) => l.productId))], order.warehouseId),
      this.prisma.companySettings.findUnique({ where: { id: 1 }, select: { allowNegativeStock: true } }),
    ]);
    const lines = order.lines.map((l) => {
      const remaining = remainingToDeliver(l.quantity, l.deliveredQty);
      return {
        salesOrderLineId: l.id,
        lineNo: l.lineNo,
        product: { id: l.product.id, sku: l.product.sku, name: l.product.name },
        unit: l.unit,
        unitFactor: l.unitFactor.toString(),
        baseUnit: l.product.baseUnit,
        ordered: l.quantity.toString(),
        delivered: l.deliveredQty.toString(),
        remaining: remaining.toString(),
        onHand: (balances.get(l.productId) ?? ZERO).toString(),
      };
    });
    return {
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        customer: order.customer,
        warehouse: order.warehouse,
        orderDate: order.orderDate.toISOString().slice(0, 10),
      },
      deliverable: DELIVERABLE_STATUSES.includes(order.status) && lines.some((l) => D(l.remaining).gt(0)),
      allowNegativeStock: company?.allowNegativeStock ?? false,
      lines,
    };
  }

  // ── Create ────────────────────────────────────────────────────────────────

  async create(dto: CreateDeliveryDto, user: RequestUser): Promise<DnDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${dto.salesOrderId}::uuid FOR UPDATE`;
      const order = await tx.salesOrder.findUnique({
        where: { id: dto.salesOrderId },
        include: { lines: { orderBy: { lineNo: 'asc' } } },
      });
      if (!order) throw new NotFoundException('Sales order not found');
      if (!DELIVERABLE_STATUSES.includes(order.status)) {
        throw deliveryError(
          409,
          'ORDER_NOT_DELIVERABLE',
          `A ${order.status.toLowerCase().replace('_', ' ')} order cannot be delivered`,
        );
      }

      const max = new Map(order.lines.map((l) => [l.id, remainingToDeliver(l.quantity, l.deliveredQty)]));
      const check = checkQuantities(dto.lines, max);
      if (check.unknown.length) throw new BadRequestException('A line does not belong to this sales order');
      if (!check.wanted.size) throw new BadRequestException('Enter a quantity to deliver on at least one line');
      if (check.over.length) {
        throw deliveryError(
          422,
          'QUANTITY_EXCEEDS_REMAINING',
          'A quantity is above what is left to deliver',
          check.over,
        );
      }

      const deliveredAt = docDateTime(dto.deliveredAt);
      const number = await this.sequences.next('DELIVERY', tx, deliveredAt);
      const delivery = await tx.delivery.create({
        data: {
          number,
          salesOrderId: order.id,
          warehouseId: order.warehouseId,
          deliveredAt,
          notes: dto.notes ?? null,
          createdById: user.id,
        },
      });

      const picked = order.lines.filter((l) => check.wanted.has(l.id));
      const posted = await this.stock.post(
        picked.map((l) => ({
          productId: l.productId,
          warehouseId: order.warehouseId,
          type: 'DELIVERY' as const,
          quantity: toBase(check.wanted.get(l.id)!, l.unitFactor).neg(),
          sourceType: 'Delivery',
          sourceId: delivery.id,
          reference: number,
        })),
        user,
        tx,
      );
      // Outs leave the average cost unchanged: one cost per product in this post.
      const costByProduct = new Map(posted.map((m) => [m.productId, m.unitCost]));

      await tx.deliveryLine.createMany({
        data: picked.map((l) => ({
          deliveryId: delivery.id,
          salesOrderLineId: l.id,
          productId: l.productId,
          quantity: check.wanted.get(l.id)!,
          unitCost: costByProduct.get(l.productId) ?? ZERO,
        })),
      });
      const after = order.lines.map((l) => ({
        quantity: l.quantity,
        deliveredQty: l.deliveredQty.add(check.wanted.get(l.id) ?? ZERO),
      }));
      for (const l of picked) {
        await tx.salesOrderLine.update({
          where: { id: l.id },
          data: { deliveredQty: { increment: check.wanted.get(l.id)! } },
        });
      }
      const status = orderStatusFromLines(after);
      if (status !== order.status) {
        await tx.salesOrder.update({ where: { id: order.id }, data: { status } });
      }

      const written = await this.load(tx, delivery.id);
      await this.audit.log(
        user,
        'Delivery',
        'create',
        null,
        {
          number,
          salesOrderId: order.id,
          salesOrderNumber: order.number,
          warehouseId: order.warehouseId,
          deliveredAt: deliveredAt.toISOString(),
          orderStatus: { before: order.status, after: status },
          lines: written.lines.map((l) => ({
            salesOrderLineId: l.salesOrderLineId,
            sku: l.product.sku,
            quantity: l.quantity.toString(),
            baseQuantity: toBase(l.quantity, l.salesOrderLine.unitFactor).toString(),
            unitCost: l.unitCost.toString(),
          })),
        },
        { entityId: delivery.id, tx },
      );
      if (status !== order.status) {
        await this.audit.log(user, 'SalesOrder', 'status', { status: order.status }, { status, delivery: number }, {
          entityId: order.id,
          tx,
        });
      }
      return toDnDetail(written, user);
    });
  }

  // ── PDF ───────────────────────────────────────────────────────────────────

  async pdfFile(id: string, lang: PdfLang): Promise<{ buffer: Buffer; filename: string }> {
    const d = await this.load(this.prisma, id);
    const spec = buildDeliveryPdf(d, lang);
    const buffer = await this.pdf.businessDocument(spec, { labels: spec.pageLabels, rtl: lang === 'ar' });
    return { buffer, filename: `${d.number}.pdf` };
  }

  private async load(db: Db, id: string): Promise<DeliveryWithDetail> {
    const d = await db.delivery.findUnique({ where: { id }, include: DN_QUERY_INCLUDE });
    if (!d) throw new NotFoundException('Delivery not found');
    d.lines.sort((a, b) => a.salesOrderLine.lineNo - b.salesOrderLine.lineNo);
    return d;
  }
}

/** API detail; unitCost / costTotal only with inventory.cost.view. Exported for tests. */
export function toDnDetail(d: DeliveryWithDetail, user: RequestUser): DnDetail {
  const showCost = user.permissions.has('inventory.cost.view');
  let costTotal: Dec = ZERO;
  const c = d.salesOrder.customer;
  const lines = d.lines.map((l) => {
    const base = toBase(l.quantity, l.salesOrderLine.unitFactor);
    costTotal = costTotal.add(base.mul(l.unitCost));
    return {
      id: l.id,
      salesOrderLineId: l.salesOrderLineId,
      lineNo: l.salesOrderLine.lineNo,
      product: { id: l.product.id, sku: l.product.sku, name: l.product.name },
      unit: l.salesOrderLine.unit,
      unitFactor: l.salesOrderLine.unitFactor.toString(),
      quantity: l.quantity.toString(),
      baseQuantity: base.toString(),
      baseUnit: l.product.baseUnit,
      ...(showCost ? { unitCost: l.unitCost.toString() } : {}),
    };
  });
  return {
    id: d.id,
    number: d.number,
    deliveredAt: d.deliveredAt.toISOString(),
    salesOrder: { id: d.salesOrder.id, number: d.salesOrder.number, status: d.salesOrder.status },
    customer: { id: c.id, code: c.code, name: c.name, address: c.address, phone: c.phone, email: c.email },
    warehouse: d.warehouse,
    createdBy: d.createdBy,
    createdAt: d.createdAt.toISOString(),
    notes: d.notes,
    lines,
    ...(showCost ? { costTotal: round2(costTotal).toFixed(2) } : {}),
  };
}
