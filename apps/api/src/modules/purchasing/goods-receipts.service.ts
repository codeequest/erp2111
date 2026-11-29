import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { GrDetail, GrListItem, Paginated, PoStatus, ThreeWayMatch } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { RequestUser } from '../../common/types/request-user';
import { round2 } from '../../common/document-totals';
import { StockService } from '../inventory/stock.service';
import { CreateGoodsReceiptDto, ListGoodsReceiptsQueryDto } from './dto/goods-receipts.dto';
import { parseDateOnly, todayDateOnly } from './po-rules';
import { planReceipt, ReceiptRuleError } from './receipt-rules';
import { loadThreeWay } from './three-way';

const REF = { select: { id: true, code: true, name: true } } as const;

const GR_LIST_INCLUDE = {
  purchaseOrder: { select: { id: true, number: true, status: true, supplier: REF } },
  warehouse: REF,
  lines: {
    select: {
      quantity: true,
      unitCost: true,
      purchaseOrderLine: { select: { unitFactor: true } },
    },
  },
} satisfies Prisma.GoodsReceiptInclude;

const GR_DETAIL_INCLUDE = {
  purchaseOrder: { select: { id: true, number: true, status: true, supplier: REF } },
  warehouse: REF,
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true, baseUnit: REF } },
      purchaseOrderLine: { select: { lineNo: true, unitFactor: true, unit: REF } },
    },
  },
} satisfies Prisma.GoodsReceiptInclude;

type GrListRow = Prisma.GoodsReceiptGetPayload<{ include: typeof GR_LIST_INCLUDE }>;
type GrDetailRow = Prisma.GoodsReceiptGetPayload<{ include: typeof GR_DETAIL_INCLUDE }>;

function lineValue(qty: Prisma.Decimal, factor: Prisma.Decimal, cost: Prisma.Decimal) {
  return qty.mul(factor).mul(cost);
}

function toListItem(r: GrListRow | GrDetailRow): GrListItem {
  const total = (r.lines as GrListRow['lines']).reduce(
    (s, l) => s.add(lineValue(l.quantity, l.purchaseOrderLine.unitFactor, l.unitCost)),
    new Prisma.Decimal(0),
  );
  return {
    id: r.id,
    number: r.number,
    purchaseOrder: {
      id: r.purchaseOrder.id,
      number: r.purchaseOrder.number,
      status: r.purchaseOrder.status as PoStatus,
    },
    supplier: r.purchaseOrder.supplier,
    warehouse: r.warehouse,
    receivedAt: r.receivedAt.toISOString(),
    lineCount: r.lines.length,
    totalValue: round2(total).toFixed(2),
    createdAt: r.createdAt.toISOString(),
  };
}

function toDetail(r: GrDetailRow): GrDetail {
  const lines = [...r.lines].sort((a, b) => a.purchaseOrderLine.lineNo - b.purchaseOrderLine.lineNo);
  return {
    ...toListItem(r),
    notes: r.notes,
    createdBy: r.createdBy,
    lines: lines.map((l) => {
      const factor = l.purchaseOrderLine.unitFactor;
      return {
        id: l.id,
        purchaseOrderLineId: l.purchaseOrderLineId,
        lineNo: l.purchaseOrderLine.lineNo,
        product: { id: l.product.id, sku: l.product.sku, name: l.product.name },
        unit: l.purchaseOrderLine.unit,
        baseUnit: l.product.baseUnit,
        unitFactor: factor.toString(),
        quantity: l.quantity.toString(),
        baseQuantity: l.quantity.mul(factor).toDecimalPlaces(4).toString(),
        unitCost: l.unitCost.toString(),
        lineValue: round2(lineValue(l.quantity, factor, l.unitCost)).toFixed(2),
      };
    }),
  };
}

@Injectable()
export class GoodsReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly stock: StockService,
  ) {}

  async list(q: ListGoodsReceiptsQueryDto): Promise<Paginated<GrListItem>> {
    const where: Prisma.GoodsReceiptWhereInput = {};
    if (q.purchaseOrderId) where.purchaseOrderId = q.purchaseOrderId;
    if (q.supplierId) where.purchaseOrder = { supplierId: q.supplierId };
    if (q.from || q.to) {
      where.receivedAt = {
        ...(q.from ? { gte: parseDateOnly(q.from) } : {}),
        ...(q.to ? { lt: new Date(parseDateOnly(q.to).getTime() + 86_400_000) } : {}),
      };
    }
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ number: contains }, { purchaseOrder: { number: contains } }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.goodsReceipt.findMany({
        where,
        orderBy: [{ receivedAt: 'desc' }, { number: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: GR_LIST_INCLUDE,
      }),
      this.prisma.goodsReceipt.count({ where }),
    ]);
    return { items: rows.map(toListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async get(id: string): Promise<GrDetail> {
    const r = await this.prisma.goodsReceipt.findUnique({ where: { id }, include: GR_DETAIL_INCLUDE });
    if (!r) throw new NotFoundException('Goods receipt not found');
    return toDetail(r);
  }

  threeWay(purchaseOrderId: string): Promise<ThreeWayMatch> {
    return loadThreeWay(this.prisma, purchaseOrderId);
  }

  /**
   * Receives goods against a PO in ONE transaction: receipt + lines, stock IN (weighted
   * average cost), PO received quantities and status, audit log.
   */
  async create(dto: CreateGoodsReceiptDto, user: RequestUser): Promise<GrDetail> {
    const receivedAt = this.resolveDate(dto.receivedAt);
    const id = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${dto.purchaseOrderId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findUnique({
        where: { id: dto.purchaseOrderId },
        include: { lines: { include: { product: { select: { sku: true, name: true } } } } },
      });
      if (!po) throw new NotFoundException('Purchase order not found');

      const warehouseId = dto.warehouseId ?? po.warehouseId;
      if (dto.warehouseId && dto.warehouseId !== po.warehouseId) {
        const w = await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { isActive: true } });
        if (!w) throw new BadRequestException('Warehouse not found');
        if (!w.isActive) throw new BadRequestException('This warehouse is inactive');
      }

      let plan;
      try {
        plan = planReceipt(
          po.status as PoStatus,
          po.lines.map((l) => ({
            id: l.id,
            lineNo: l.lineNo,
            productId: l.productId,
            productLabel: l.product.name,
            quantity: l.quantity,
            receivedQty: l.receivedQty,
            unitFactor: l.unitFactor,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
          })),
          dto.lines,
        );
      } catch (e) {
        if (e instanceof ReceiptRuleError) {
          if (e.kind === 'status') throw new ConflictException(e.message);
          if (e.kind === 'over') throw new UnprocessableEntityException(e.message);
          throw new BadRequestException(e.message);
        }
        throw e;
      }

      const number = await this.sequences.next('GOODS_RECEIPT', tx, receivedAt);
      const receipt = await tx.goodsReceipt.create({
        data: {
          number,
          purchaseOrderId: po.id,
          warehouseId,
          receivedAt,
          notes: dto.notes ?? null,
          createdById: user.id,
          lines: {
            create: plan.lines.map((l) => ({
              purchaseOrderLineId: l.purchaseOrderLineId,
              productId: l.productId,
              quantity: l.quantity,
              unitCost: l.unitCost,
            })),
          },
        },
      });

      await this.stock.post(
        plan.lines.map((l) => ({
          productId: l.productId,
          warehouseId,
          type: 'RECEIPT' as const,
          quantity: l.baseQuantity,
          unitCost: l.unitCost,
          sourceType: 'GoodsReceipt',
          sourceId: receipt.id,
          reference: number,
        })),
        user,
        tx,
      );

      for (const l of plan.lines) {
        await tx.purchaseOrderLine.update({
          where: { id: l.purchaseOrderLineId },
          data: { receivedQty: l.newReceivedQty },
        });
      }
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: plan.status } });

      await this.audit.log(
        user,
        'GoodsReceipt',
        'create',
        null,
        {
          number,
          purchaseOrder: po.number,
          warehouseId,
          receivedAt: receivedAt.toISOString(),
          lines: plan.lines.map((l) => ({
            purchaseOrderLineId: l.purchaseOrderLineId,
            quantity: l.quantity.toString(),
            baseQuantity: l.baseQuantity.toString(),
            unitCost: l.unitCost.toString(),
          })),
        },
        { entityId: receipt.id, tx },
      );
      if (plan.status !== po.status) {
        await this.audit.log(
          user,
          'PurchaseOrder',
          'receive',
          { status: po.status },
          { status: plan.status, receipt: number },
          { entityId: po.id, tx },
        );
      }
      return receipt.id;
    });
    return this.get(id);
  }

  /** YYYY-MM-DD -> timestamp: now for today, noon UTC for a past day; future dates refused. */
  private resolveDate(value?: string): Date {
    const today = todayDateOnly();
    if (!value || value === today) return new Date();
    if (Number.isNaN(parseDateOnly(value).getTime())) throw new BadRequestException('Invalid receipt date');
    if (value > today) throw new BadRequestException('The receipt date cannot be in the future');
    return new Date(`${value}T12:00:00Z`);
  }
}
