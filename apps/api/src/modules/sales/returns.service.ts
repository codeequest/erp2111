import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Paginated, RetDetail, RetListItem, RetOrderPrefill } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/services/sequence.service';
import { RequestUser } from '../../common/types/request-user';
import { D } from '../../common/document-totals';
import { StockService } from '../inventory/stock.service';
import { CreditNoteSourceLine, InvoiceService } from '../invoicing/invoices.service';
import { CreateReturnDto, ListDocsQueryDto } from './dto/deliveries.dto';
import {
  checkQuantities,
  creditableQty,
  creditEstimate,
  documentDiscountFactor,
  fromBase,
  netBaseUnitPrice,
  netLineUnitPrice,
  orderStatusFromLines,
  returnLineTotals,
  returnUnitCost,
  RETURNABLE_STATUSES,
  toBase,
} from './deliveries-rules';
import { dateRange, deliveryError, docDateTime } from './deliveries.service';
import { currentUnitCost } from './sales-rules';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const UNIT = { select: { id: true, code: true, name: true } } as const;
const POSTED_INVOICE = ['POSTED', 'PARTIALLY_PAID', 'PAID'] as const;

const RET_INCLUDE = {
  salesOrder: { select: { id: true, number: true, status: true } },
  customer: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true } },
  creditNote: { select: { id: true, number: true, status: true, total: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true, baseUnit: UNIT } },
      salesOrderLine: { select: { lineNo: true, unitFactor: true, unit: UNIT } },
    },
  },
} satisfies Prisma.CustomerReturnInclude;

export type ReturnWithDetail = Prisma.CustomerReturnGetPayload<{ include: typeof RET_INCLUDE }>;

/** Per sales order line: delivered (line unit, all delivery notes), returned (line unit), delivery costs. */
interface LineHistory {
  delivered: Dec;
  returned: Dec;
  deliveries: { baseQty: Dec; unitCost: Dec }[];
}

@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly stock: StockService,
    private readonly invoices: InvoiceService,
  ) {}

  // ── Read ──────────────────────────────────────────────────────────────────

  async findAll(q: ListDocsQueryDto): Promise<Paginated<RetListItem>> {
    const where: Prisma.CustomerReturnWhereInput = {};
    if (q.salesOrderId) where.salesOrderId = q.salesOrderId;
    if (q.customerId) where.customerId = q.customerId;
    const range = dateRange(q.from, q.to);
    if (range) where.returnedAt = range;
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { number: contains },
        { salesOrder: { number: contains } },
        { customer: { name: contains } },
        { customer: { code: contains } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.customerReturn.findMany({
        where,
        orderBy: [{ returnedAt: 'desc' }, { number: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: RET_INCLUDE,
      }),
      this.prisma.customerReturn.count({ where }),
    ]);
    return {
      items: rows.map((r) => {
        const { lines, subtotal: _s, taxTotal: _t, ...rest } = toRetDetail(r);
        return { ...rest, lineCount: lines.length };
      }),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, db: Db = this.prisma): Promise<RetDetail> {
    return toRetDetail(await this.load(db, id));
  }

  async prefill(salesOrderId: string): Promise<RetOrderPrefill> {
    const order = await this.prisma.salesOrder.findUnique({
      where: { id: salesOrderId },
      include: {
        customer: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        lines: {
          orderBy: { lineNo: 'asc' },
          include: { product: { select: { id: true, sku: true, name: true } }, unit: UNIT },
        },
      },
    });
    if (!order) throw new NotFoundException('Sales order not found');
    const [history, posted] = await Promise.all([
      this.history(this.prisma, order.lines),
      this.prisma.invoice.count({
        where: { salesOrderId, type: 'CUSTOMER_INVOICE', status: { in: [...POSTED_INVOICE] } },
      }),
    ]);
    const lines = order.lines.map((l) => {
      const h = history.get(l.id)!;
      const returnable = h.delivered.sub(h.returned);
      return {
        salesOrderLineId: l.id,
        lineNo: l.lineNo,
        product: l.product,
        unit: l.unit,
        unitFactor: l.unitFactor.toString(),
        ordered: l.quantity.toString(),
        delivered: h.delivered.toString(),
        returned: h.returned.toString(),
        returnable: (returnable.gt(0) ? returnable : ZERO).toString(),
        unitPrice: l.unitPrice.toString(),
        discountPct: l.discountPct.toFixed(2),
        taxRate: l.taxRate.toFixed(2),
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
      returnable: RETURNABLE_STATUSES.includes(order.status) && lines.some((l) => D(l.returnable).gt(0)),
      hasPostedInvoice: posted > 0,
      lines,
    };
  }

  // ── Create ────────────────────────────────────────────────────────────────

  async create(dto: CreateReturnDto, user: RequestUser): Promise<RetDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${dto.salesOrderId}::uuid FOR UPDATE`;
      const order = await tx.salesOrder.findUnique({
        where: { id: dto.salesOrderId },
        include: {
          customer: { select: { id: true, isActive: true } },
          lines: {
            orderBy: { lineNo: 'asc' },
            include: { product: { select: { id: true, name: true, averageCost: true, purchasePrice: true } } },
          },
        },
      });
      if (!order) throw new NotFoundException('Sales order not found');
      if (!RETURNABLE_STATUSES.includes(order.status)) {
        throw deliveryError(
          409,
          'ORDER_NOT_RETURNABLE',
          `Goods of a ${order.status.toLowerCase().replace('_', ' ')} order cannot be returned`,
        );
      }

      const history = await this.history(tx, order.lines);
      const max = new Map(
        order.lines.map((l) => {
          const h = history.get(l.id)!;
          const r = h.delivered.sub(h.returned);
          return [l.id, r.gt(0) ? r : ZERO];
        }),
      );
      const check = checkQuantities(dto.lines, max);
      if (check.unknown.length) throw new BadRequestException('A line does not belong to this sales order');
      if (!check.wanted.size) throw new BadRequestException('Enter a quantity to return on at least one line');
      if (check.over.length) {
        throw deliveryError(
          422,
          'QUANTITY_EXCEEDS_RETURNABLE',
          'A quantity is above what was delivered and not yet returned',
          check.over,
        );
      }

      const returnedAt = docDateTime(dto.returnedAt);
      const number = await this.sequences.next('CUSTOMER_RETURN', tx, returnedAt);
      const ret = await tx.customerReturn.create({
        data: {
          number,
          customerId: order.customerId,
          salesOrderId: order.id,
          warehouseId: order.warehouseId,
          returnedAt,
          reason: dto.reason,
          createdById: user.id,
        },
      });

      const picked = order.lines.filter((l) => check.wanted.has(l.id));
      const docFactor = documentDiscountFactor(order.discountType, order.discountValue, order.subtotal);
      const costs = new Map(
        picked.map((l) => [
          l.id,
          returnUnitCost(history.get(l.id)!.deliveries, currentUnitCost(l.product.averageCost, l.product.purchasePrice)),
        ]),
      );
      await this.stock.post(
        picked.map((l) => ({
          productId: l.productId,
          warehouseId: order.warehouseId,
          type: 'CUSTOMER_RETURN' as const,
          quantity: toBase(check.wanted.get(l.id)!, l.unitFactor),
          unitCost: costs.get(l.id)!,
          sourceType: 'CustomerReturn',
          sourceId: ret.id,
          reference: number,
        })),
        user,
        tx,
      );
      await tx.customerReturnLine.createMany({
        data: picked.map((l) => ({
          returnId: ret.id,
          productId: l.productId,
          quantity: toBase(check.wanted.get(l.id)!, l.unitFactor),
          unitPrice: netBaseUnitPrice(l.unitPrice, l.discountPct, l.unitFactor, docFactor),
          taxRate: l.taxRate,
          salesOrderLineId: l.id,
        })),
      });

      // T10 rule: returned goods are no longer "delivered" (they become invoiceable / deliverable again).
      const keptAfter = new Map<string, Dec>();
      for (const l of order.lines) {
        const after = l.deliveredQty.sub(check.wanted.get(l.id) ?? ZERO);
        keptAfter.set(l.id, after.gt(0) ? after : ZERO);
      }
      for (const l of picked) {
        await tx.salesOrderLine.update({ where: { id: l.id }, data: { deliveredQty: keptAfter.get(l.id)! } });
      }
      const status = orderStatusFromLines(order.lines.map((l) => ({ quantity: l.quantity, deliveredQty: keptAfter.get(l.id)! })));
      if (status !== order.status) {
        await tx.salesOrder.update({ where: { id: order.id }, data: { status } });
        await this.audit.log(user, 'SalesOrder', 'status', { status: order.status }, { status, customerReturn: number }, {
          entityId: order.id,
          tx,
        });
      }

      const creditNote = await this.autoCreditNote(tx, user, {
        returnId: ret.id,
        number,
        returnedAt,
        order,
        picked,
        wanted: check.wanted,
        keptAfter,
        costs,
        docFactor,
      });

      const detail = await this.findOne(ret.id, tx);
      await this.audit.log(
        user,
        'CustomerReturn',
        'create',
        null,
        {
          number,
          salesOrderId: order.id,
          salesOrderNumber: order.number,
          customerId: order.customerId,
          warehouseId: order.warehouseId,
          returnedAt: returnedAt.toISOString(),
          reason: dto.reason,
          orderStatus: { before: order.status, after: status },
          creditNote: creditNote ? { id: creditNote.id, number: creditNote.number, total: creditNote.total } : null,
          lines: detail.lines.map((l) => ({
            salesOrderLineId: l.salesOrderLineId,
            sku: l.product.sku,
            quantity: l.quantity,
            baseQuantity: l.baseQuantity,
            unitPrice: l.unitPrice,
            taxRate: l.taxRate,
            unitCost: costs.get(l.salesOrderLineId!)?.toString() ?? null,
          })),
        },
        { entityId: ret.id, tx },
      );
      return detail;
    });
  }

  /**
   * Credit note of a return (see the contract in packages/shared/src/deliveries.ts): credits only what
   * the customer was billed for (posted invoices) and does not keep any more. null when nothing to credit.
   */
  private async autoCreditNote(
    tx: Tx,
    user: RequestUser,
    c: {
      returnId: string;
      number: string;
      returnedAt: Date;
      order: {
        id: string;
        customerId: string;
        customer: { isActive: boolean };
      };
      picked: {
        id: string;
        productId: string;
        unitFactor: Dec;
        unitPrice: Dec;
        discountPct: Dec;
        taxRate: Dec;
        product: { name: string };
      }[];
      wanted: Map<string, Dec>;
      keptAfter: Map<string, Dec>;
      costs: Map<string, Dec>;
      docFactor: Dec;
    },
  ) {
    const ids = c.picked.map((l) => l.id);
    const used = await tx.invoiceLine.findMany({
      where: {
        salesOrderLineId: { in: ids },
        invoice: {
          OR: [
            { type: 'CUSTOMER_INVOICE', status: { in: [...POSTED_INVOICE] } },
            { type: 'CUSTOMER_CREDIT_NOTE', status: { not: 'CANCELLED' }, customerReturnId: { not: null } },
          ],
        },
      },
      select: { salesOrderLineId: true, quantity: true, unitFactor: true, invoice: { select: { type: true } } },
    });
    const invoicedBase = new Map<string, Dec>();
    const creditedBase = new Map<string, Dec>();
    for (const u of used) {
      const m = u.invoice.type === 'CUSTOMER_INVOICE' ? invoicedBase : creditedBase;
      m.set(u.salesOrderLineId!, (m.get(u.salesOrderLineId!) ?? ZERO).add(u.quantity.mul(u.unitFactor)));
    }

    const toCredit = c.picked
      .map((l) => ({
        line: l,
        qty: creditableQty(
          c.wanted.get(l.id)!,
          fromBase(invoicedBase.get(l.id) ?? ZERO, l.unitFactor),
          fromBase(creditedBase.get(l.id) ?? ZERO, l.unitFactor),
          c.keptAfter.get(l.id)!,
        ),
      }))
      .filter((x) => x.qty.gt(0));
    if (!toCredit.length) return null;

    // Latest posted invoice of the order, when what it has left to credit covers this credit note.
    const invoice = await tx.invoice.findFirst({
      where: { salesOrderId: c.order.id, type: 'CUSTOMER_INVOICE', status: { in: [...POSTED_INVOICE] } },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, total: true },
    });
    let invoiceId: string | undefined;
    if (invoice) {
      const credited = await tx.invoice.aggregate({
        where: { originalInvoiceId: invoice.id, type: 'CUSTOMER_CREDIT_NOTE', status: { not: 'CANCELLED' } },
        _sum: { total: true },
      });
      const remaining = invoice.total.sub(credited._sum.total ?? ZERO);
      const estimate = creditEstimate(
        toCredit.map(({ line, qty }) => ({
          quantity: qty,
          unitPrice: line.unitPrice,
          discountPct: line.discountPct,
          taxRate: line.taxRate,
        })),
      );
      if (estimate.gt(0) && estimate.lte(remaining)) invoiceId = invoice.id;
    }

    const lines: CreditNoteSourceLine[] = toCredit.map(({ line, qty }) => ({
      productId: line.productId,
      description: line.product.name,
      quantity: qty,
      // With the invoice, its document discount applies; without, the order discounts are folded in.
      unitPrice: invoiceId ? line.unitPrice : netLineUnitPrice(line.unitPrice, line.discountPct, c.docFactor),
      discountPct: invoiceId ? line.discountPct : ZERO,
      taxRate: line.taxRate,
      unitFactor: line.unitFactor,
      unitCost: c.costs.get(line.id)!,
      salesOrderLineId: line.id,
    }));
    const note = await this.invoices.createCreditNote(
      {
        ...(invoiceId ? { invoiceId } : { customerId: c.order.customerId }),
        lines,
        customerReturnId: c.returnId,
        issueDate: c.returnedAt.toISOString().slice(0, 10),
        notes: `Customer return ${c.number}`,
        post: c.order.customer.isActive,
      },
      user,
      tx,
    );
    return note;
  }

  /** Delivered / returned quantities (line unit) and delivery costs of order lines. */
  private async history(db: Db, lines: { id: string; unitFactor: Dec }[]): Promise<Map<string, LineHistory>> {
    const ids = lines.map((l) => l.id);
    const [dl, rl] = await Promise.all([
      db.deliveryLine.findMany({
        where: { salesOrderLineId: { in: ids } },
        select: { salesOrderLineId: true, quantity: true, unitCost: true },
      }),
      db.customerReturnLine.findMany({
        where: { salesOrderLineId: { in: ids } },
        select: { salesOrderLineId: true, quantity: true },
      }),
    ]);
    const factor = new Map(lines.map((l) => [l.id, l.unitFactor]));
    const map = new Map<string, LineHistory>(ids.map((id) => [id, { delivered: ZERO, returned: ZERO, deliveries: [] }]));
    for (const d of dl) {
      const h = map.get(d.salesOrderLineId)!;
      h.delivered = h.delivered.add(d.quantity);
      h.deliveries.push({ baseQty: toBase(d.quantity, factor.get(d.salesOrderLineId)!), unitCost: d.unitCost });
    }
    const returnedBase = new Map<string, Dec>();
    for (const r of rl) {
      returnedBase.set(r.salesOrderLineId!, (returnedBase.get(r.salesOrderLineId!) ?? ZERO).add(r.quantity));
    }
    for (const [id, base] of returnedBase) map.get(id)!.returned = fromBase(base, factor.get(id)!);
    return map;
  }

  private async load(db: Db, id: string): Promise<ReturnWithDetail> {
    const r = await db.customerReturn.findUnique({ where: { id }, include: RET_INCLUDE });
    if (!r) throw new NotFoundException('Customer return not found');
    r.lines.sort((a, b) => (a.salesOrderLine?.lineNo ?? 0) - (b.salesOrderLine?.lineNo ?? 0));
    return r;
  }
}

/** API detail. Exported for tests. */
export function toRetDetail(r: ReturnWithDetail): RetDetail {
  let subtotal = ZERO;
  let taxTotal = ZERO;
  const lines = r.lines.map((l) => {
    const factor = l.salesOrderLine?.unitFactor ?? D(1);
    const t = returnLineTotals(l.quantity, l.unitPrice, l.taxRate);
    subtotal = subtotal.add(t.lineSubtotal);
    taxTotal = taxTotal.add(t.lineTax);
    return {
      id: l.id,
      salesOrderLineId: l.salesOrderLineId,
      product: { id: l.product.id, sku: l.product.sku, name: l.product.name },
      unit: l.salesOrderLine?.unit ?? l.product.baseUnit,
      unitFactor: factor.toString(),
      quantity: fromBase(l.quantity, factor).toString(),
      baseQuantity: l.quantity.toString(),
      baseUnit: l.product.baseUnit,
      unitPrice: l.unitPrice.toString(),
      taxRate: l.taxRate.toFixed(2),
      lineSubtotal: t.lineSubtotal.toFixed(2),
      lineTax: t.lineTax.toFixed(2),
      lineTotal: t.lineTotal.toFixed(2),
    };
  });
  return {
    id: r.id,
    number: r.number,
    returnedAt: r.returnedAt.toISOString(),
    reason: r.reason,
    salesOrder: r.salesOrder,
    customer: r.customer,
    warehouse: r.warehouse,
    total: subtotal.add(taxTotal).toFixed(2),
    subtotal: subtotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    creditNote: r.creditNote
      ? { id: r.creditNote.id, number: r.creditNote.number, status: r.creditNote.status, total: r.creditNote.total.toFixed(2) }
      : null,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    lines,
  };
}
