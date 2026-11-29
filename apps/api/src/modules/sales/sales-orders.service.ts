import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SalesOrderStatus } from '@prisma/client';
import type {
  ConfirmCheck,
  SalesOrderDetail,
  SalesOrderLineDto,
  SalesOrderListItem,
  SalesOrderPage,
  SalesFormOptions,
  SalesProductOption,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { AuditService } from '../../core/audit/audit.service';
import { SequenceService } from '../../core/settings/sequence.service';
import { SettingsService } from '../../core/settings/settings.service';
import { canSeeCost, lockBalance } from '../inventory/stock-ledger';
import { customerFinancials } from './customer-financials';
import {
  ConfirmOrderDto,
  CancelOrderDto,
  ProductOptionsQueryDto,
  SalesOrderDto,
  SalesOrderQueryDto,
} from './dto/sales.dto';
import {
  baseQty,
  creditCheck,
  lineAmounts,
  lineMargin,
  marginPct,
  money,
  orderTotals,
  shortage,
} from './sales-math';

type Db = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ZERO = D(0);
/** Orders whose goods are promised but not all delivered: they reserve stock. */
const RESERVING: SalesOrderStatus[] = ['CONFIRMED', 'PARTIALLY_DELIVERED'];

const DETAIL_INCLUDE = {
  customer: true,
  warehouse: true,
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, sku: true, name: true, averageCost: true } },
      unit: { select: { id: true, code: true } },
    },
  },
  _count: {
    select: {
      deliveries: true,
      invoices: { where: { status: { not: 'CANCELLED' } } },
    },
  },
} satisfies Prisma.SalesOrderInclude;
type OrderWithLines = Prisma.SalesOrderGetPayload<{ include: typeof DETAIL_INCLUDE }>;

/** A 409 whose body carries the failed checks, so the screen can show them. */
class CheckFailedException extends ConflictException {
  constructor(code: 'STOCK_SHORTAGE' | 'CREDIT_LIMIT', message: string, check: ConfirmCheck) {
    super({ statusCode: 409, error: 'Conflict', code, message, check });
  }
}

/**
 * Quotations and sales orders. A quotation is a sales order in status
 * QUOTATION numbered QUO-…; confirming it gives it an SO-… number (the QUO-…
 * number is kept in quotation_no). Confirming does not move stock — the
 * delivery does — but it reserves it: confirmed orders count against the stock
 * available to the next confirmation.
 */
@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequenceService,
    private readonly settings: SettingsService,
  ) {}

  // ── Read ───────────────────────────────────────────────────────────────────

  async findAll(
    q: Pick<SalesOrderQueryDto, 'search' | 'status' | 'customerId' | 'page' | 'pageSize'>,
    _user: RequestUser,
  ): Promise<SalesOrderPage> {
    const where: Prisma.SalesOrderWhereInput = {
      customerId: q.customerId,
      status: q.status?.length ? { in: q.status } : undefined,
    };
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { number: contains },
        { quotationNo: contains },
        { customer: { name: contains } },
        { customer: { code: contains } },
      ];
    }
    const [total, rows, company] = await Promise.all([
      this.prisma.salesOrder.count({ where }),
      this.prisma.salesOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          customer: { select: { id: true, code: true, name: true } },
          warehouse: { select: { id: true, code: true } },
          createdBy: { select: { id: true, fullName: true } },
          _count: { select: { lines: true } },
        },
      }),
      this.settings.companyRecord(),
    ]);
    return {
      currency: company.currency,
      items: rows.map((o): SalesOrderListItem => ({
        id: o.id,
        number: o.number,
        quotationNo: o.quotationNo,
        status: o.status,
        customer: o.customer,
        warehouse: o.warehouse,
        orderDate: isoDate(o.orderDate),
        validUntil: o.validUntil ? isoDate(o.validUntil) : null,
        total: o.total.toFixed(2),
        lineCount: o._count.lines,
        createdBy: o.createdBy,
        createdAt: o.createdAt.toISOString(),
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, user: RequestUser): Promise<SalesOrderDetail> {
    const [o, company] = await Promise.all([
      this.prisma.salesOrder.findUnique({ where: { id }, include: DETAIL_INCLUDE }),
      this.settings.companyRecord(),
    ]);
    if (!o) throw new NotFoundException('Quotation / order not found');
    return toDetail(o, user, company.currency);
  }

  /** Warehouses, tax rates and currency for the quotation form. */
  async formOptions(): Promise<SalesFormOptions> {
    const [warehouses, rates, company] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { isActive: true },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      }),
      this.prisma.taxRate.findMany({ where: { isActive: true }, orderBy: { rate: 'asc' } }),
      this.settings.companyRecord(),
    ]);
    return {
      currency: company.currency,
      warehouses,
      taxRates: rates.map((t) => ({
        id: t.id,
        name: t.name,
        rate: t.rate.toString(),
        isDefault: t.id === company.defaultTaxRateId,
      })),
    };
  }

  /** Products for the line picker, with prices per sale unit and stock. */
  async productOptions(
    q: ProductOptionsQueryDto,
    user: RequestUser,
  ): Promise<SalesProductOption[]> {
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
        include: {
          baseUnit: true,
          taxRate: true,
          units: { where: { forSale: true }, include: { unit: true }, orderBy: { factor: 'asc' } },
          stockBalances: { where: { warehouseId: q.warehouseId } },
        },
      }),
      this.prisma.companySettings.findUnique({
        where: { id: 1 },
        include: { defaultTaxRate: true },
      }),
    ]);
    const reserved = await reservedStock(
      this.prisma,
      q.warehouseId,
      products.map((p) => p.id),
    );
    const seeCost = canSeeCost(user);
    return products.map((p) => {
      const onHand = p.stockBalances[0]?.quantity ?? ZERO;
      const units = [
        { unitId: p.baseUnitId, code: p.baseUnit.code, factor: D(1), isBase: true },
        ...p.units
          .filter((u) => u.unitId !== p.baseUnitId)
          .map((u) => ({ unitId: u.unitId, code: u.unit.code, factor: u.factor, isBase: false })),
      ];
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        barcode: p.barcode,
        taxRate: (p.taxRate?.rate ?? company?.defaultTaxRate?.rate ?? ZERO).toString(),
        units: units.map((u) => ({
          unitId: u.unitId,
          code: u.code,
          factor: u.factor.toString(),
          price: money(p.salePrice.mul(u.factor)).toFixed(2),
          isBase: u.isBase,
        })),
        onHand: onHand.toString(),
        available: onHand.sub(reserved.get(p.id) ?? ZERO).toString(),
        ...(seeCost ? { averageCost: p.averageCost.toString() } : {}),
      };
    });
  }

  // ── Quotations ─────────────────────────────────────────────────────────────

  async create(dto: SalesOrderDto, user: RequestUser): Promise<SalesOrderDetail> {
    const id = await this.prisma.$transaction(async (tx) => {
      await assertPartners(tx, dto);
      const built = await buildLines(tx, dto);
      const number = await this.sequences.next('QUOTATION', tx);
      const o = await tx.salesOrder.create({
        data: {
          number,
          customerId: dto.customerId,
          warehouseId: dto.warehouseId,
          status: 'QUOTATION',
          orderDate: dto.orderDate ? new Date(dto.orderDate) : todayDate(),
          validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
          notes: dto.notes ?? null,
          createdById: user.id,
          ...totalsData(built.totals),
          lines: { create: built.lines },
        },
      });
      await this.audit.log(user, 'SalesOrder', 'create', null, built.snapshot(number, dto), {
        entityId: o.id,
        tx,
      });
      return o.id;
    });
    return this.findOne(id, user);
  }

  /** Replaces the header and all lines of a quotation. Confirmed orders are immutable. */
  async update(id: string, dto: SalesOrderDto, user: RequestUser): Promise<SalesOrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await lockOrder(tx, id);
      if (existing.status !== 'QUOTATION') {
        throw new ConflictException('Only a quotation can be edited; this order is confirmed');
      }
      await assertPartners(tx, dto);
      const built = await buildLines(tx, dto);
      const before = await tx.salesOrder.findUniqueOrThrow({
        where: { id },
        include: { lines: { include: { product: true, unit: true }, orderBy: { lineNo: 'asc' } } },
      });
      await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
      await tx.salesOrder.update({
        where: { id },
        data: {
          customerId: dto.customerId,
          warehouseId: dto.warehouseId,
          orderDate: dto.orderDate ? new Date(dto.orderDate) : before.orderDate,
          validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
          notes: dto.notes ?? null,
          ...totalsData(built.totals),
          lines: { create: built.lines },
        },
      });
      await this.audit.log(
        user,
        'SalesOrder',
        'update',
        storedSnapshot(before),
        built.snapshot(before.number, dto),
        { entityId: id, tx },
      );
    });
    return this.findOne(id, user);
  }

  // ── Confirmation ───────────────────────────────────────────────────────────

  /** The checks a confirmation would run, without confirming (for the screen). */
  async confirmCheck(id: string, user: RequestUser): Promise<ConfirmCheck> {
    return this.prisma.$transaction((tx) => this.runChecks(tx, id, user, false));
  }

  /**
   * Quotation → sales order. Inside one transaction: locks the order, the
   * customer and the stock rows of its products, so two confirmations can't
   * both use the same stock or the same credit; then checks stock (unless the
   * company allows negative stock) and the credit limit (unless overridden with
   * sales.credit.override), and gives the order its SO number.
   */
  async confirm(id: string, dto: ConfirmOrderDto, user: RequestUser): Promise<SalesOrderDetail> {
    await this.prisma.$transaction(
      async (tx) => {
        const check = await this.runChecks(tx, id, user, true);
        if (!check.stock.ok && !check.stock.allowNegative) {
          const n = check.stock.lines.filter((l) => D(l.shortage).greaterThan(0)).length;
          throw new CheckFailedException(
            'STOCK_SHORTAGE',
            `Not enough stock for ${n} product${n > 1 ? 's' : ''}`,
            check,
          );
        }
        let override = false;
        if (!check.credit.ok) {
          if (!dto.overrideCredit) {
            throw new CheckFailedException(
              'CREDIT_LIMIT',
              `This order puts the customer ${check.credit.excess} over their credit limit`,
              check,
            );
          }
          if (!check.credit.canOverride) {
            throw new ForbiddenException(
              'You need the sales.credit.override permission to confirm above the credit limit',
            );
          }
          override = true;
        }

        const order = await tx.salesOrder.findUniqueOrThrow({ where: { id } });
        const number = await this.sequences.next('SALES_ORDER', tx);
        await tx.salesOrder.update({
          where: { id },
          data: {
            number,
            quotationNo: order.number,
            status: 'CONFIRMED',
            confirmedAt: new Date(),
            creditOverride: override,
          },
        });
        await this.audit.log(
          user,
          'SalesOrder',
          'confirm',
          { number: order.number, status: order.status },
          {
            number,
            status: 'CONFIRMED',
            creditOverride: override,
            exposure: check.credit.exposure,
            creditLimit: check.credit.limit,
            stockShortages: check.stock.lines.filter((l) => D(l.shortage).greaterThan(0)).length,
          },
          { entityId: id, tx },
        );
      },
      { timeout: 15000 },
    );
    return this.findOne(id, user);
  }

  private async runChecks(
    tx: Db,
    id: string,
    user: RequestUser,
    lock: boolean,
  ): Promise<ConfirmCheck> {
    const order = lock
      ? await lockOrder(tx, id)
      : await tx.salesOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Quotation / order not found');
    if (order.status !== 'QUOTATION') {
      throw new ConflictException(`This order is already ${order.status.toLowerCase()}`);
    }
    const lines = await tx.salesOrderLine.findMany({
      where: { salesOrderId: id },
      include: { product: { include: { baseUnit: true } } },
    });
    if (!lines.length) throw new BadRequestException('The quotation has no lines');
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: order.customerId } });
    if (!customer.isActive) {
      throw new BadRequestException(`The customer ${customer.name} is inactive`);
    }

    // Credit — lock the customer so concurrent confirmations queue up.
    if (lock)
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customer.id}::uuid FOR UPDATE`;
    const fin = (await customerFinancials(tx, [customer.id], id)).get(customer.id)!;
    const credit = creditCheck(customer.creditLimit, fin.balance, fin.openOrders, order.total);

    // Stock — required base quantity per product, against on hand − reserved.
    const required = new Map<string, Prisma.Decimal>();
    for (const l of lines) {
      required.set(
        l.productId,
        (required.get(l.productId) ?? ZERO).add(baseQty(l.quantity, l.unitFactor)),
      );
    }
    const productIds = [...required.keys()].sort(); // stable order: no deadlocks
    const onHand = new Map<string, Prisma.Decimal>();
    if (lock) {
      for (const pid of productIds) onHand.set(pid, await lockBalance(tx, pid, order.warehouseId));
    } else {
      const balances = await tx.stockBalance.findMany({
        where: { warehouseId: order.warehouseId, productId: { in: productIds } },
      });
      for (const b of balances) onHand.set(b.productId, b.quantity);
    }
    const reserved = await reservedStock(tx, order.warehouseId, productIds, id);
    const company = await tx.companySettings.findUnique({ where: { id: 1 } });

    const stockLines = productIds.map((pid) => {
      const p = lines.find((l) => l.productId === pid)!.product;
      const have = onHand.get(pid) ?? ZERO;
      const held = reserved.get(pid) ?? ZERO;
      const available = have.sub(held);
      const need = required.get(pid)!;
      return {
        productId: pid,
        sku: p.sku,
        name: p.name,
        unit: p.baseUnit.code,
        required: need.toString(),
        onHand: have.toString(),
        reserved: held.toString(),
        available: available.toString(),
        shortage: shortage(need, available).toString(),
      };
    });

    return {
      stock: {
        ok: stockLines.every((l) => D(l.shortage).isZero()),
        allowNegative: company?.allowNegativeStock ?? false,
        lines: stockLines,
      },
      credit: {
        ok: credit.ok,
        limit: customer.creditLimit?.toFixed(2) ?? null,
        balance: fin.balance.toFixed(2),
        openOrders: fin.openOrders.toFixed(2),
        thisOrder: order.total.toFixed(2),
        exposure: credit.exposure.toFixed(2),
        excess: credit.excess?.toFixed(2) ?? null,
        canOverride: user.permissions.has('sales.credit.override'),
      },
    };
  }

  // ── Cancellation ───────────────────────────────────────────────────────────

  /**
   * Cancels a quotation or a confirmed order that has nothing delivered or
   * invoiced yet (those need a return / credit note instead). Its stock
   * reservation ends with it; nothing else changes, the document is kept.
   */
  async cancel(id: string, dto: CancelOrderDto, user: RequestUser): Promise<SalesOrderDetail> {
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      const blocker = await cancelBlocker(tx, order);
      if (blocker) throw new ConflictException(blocker);
      await tx.salesOrder.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.log(
        user,
        'SalesOrder',
        'cancel',
        { number: order.number, status: order.status },
        { number: order.number, status: 'CANCELLED', reason: dto.reason },
        { entityId: id, tx },
      );
    });
    return this.findOne(id, user);
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Locks the order row until the transaction ends. */
async function lockOrder(tx: Db, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM sales_orders WHERE id = ${id}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException('Quotation / order not found');
  return tx.salesOrder.findUniqueOrThrow({ where: { id } });
}

/** Why an order can't be cancelled, or null if it can. */
async function cancelBlocker(
  db: Pick<Db, 'delivery' | 'invoice'>,
  order: { id: string; status: SalesOrderStatus },
): Promise<string | null> {
  if (order.status === 'CANCELLED') return 'This order is already cancelled';
  if (order.status !== 'QUOTATION' && order.status !== 'CONFIRMED') {
    return 'Goods were delivered on this order: register a return instead of cancelling';
  }
  const [deliveries, invoices] = await Promise.all([
    db.delivery.count({ where: { salesOrderId: order.id } }),
    db.invoice.count({ where: { salesOrderId: order.id, status: { not: 'CANCELLED' } } }),
  ]);
  if (deliveries)
    return 'Goods were delivered on this order: register a return instead of cancelling';
  if (invoices) return 'This order is invoiced: issue a credit note instead of cancelling';
  return null;
}

/**
 * Base units promised to confirmed orders and not delivered yet, per product.
 * delivered_qty is in the line's unit, like quantity.
 */
async function reservedStock(
  db: Pick<Db, '$queryRaw'>,
  warehouseId: string,
  productIds: string[],
  excludeOrderId?: string,
): Promise<Map<string, Prisma.Decimal>> {
  if (!productIds.length) return new Map();
  const rows = await db.$queryRaw<{ product_id: string; qty: Prisma.Decimal }[]>`
    SELECT l.product_id, SUM((l.quantity - l.delivered_qty) * l.unit_factor) AS qty
    FROM sales_order_lines l
    JOIN sales_orders so ON so.id = l.sales_order_id
    WHERE so.warehouse_id = ${warehouseId}::uuid
      AND so.status::text = ANY(${RESERVING}::text[])
      AND so.id <> COALESCE(${excludeOrderId ?? null}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      AND l.product_id = ANY(${productIds}::uuid[])
    GROUP BY l.product_id`;
  return new Map(rows.map((r) => [r.product_id, D(r.qty)]));
}

async function assertPartners(tx: Db, dto: SalesOrderDto) {
  const [customer, warehouse] = await Promise.all([
    tx.customer.findUnique({ where: { id: dto.customerId } }),
    tx.warehouse.findUnique({ where: { id: dto.warehouseId } }),
  ]);
  if (!customer) throw new BadRequestException('Customer not found');
  if (!customer.isActive)
    throw new BadRequestException(`The customer ${customer.name} is inactive`);
  if (!warehouse) throw new BadRequestException('Warehouse not found');
  if (!warehouse.isActive)
    throw new BadRequestException(`The warehouse ${warehouse.code} is inactive`);
  if (dto.validUntil && dto.orderDate && dto.validUntil < dto.orderDate) {
    throw new BadRequestException('"Valid until" must be on or after the order date');
  }
}

/**
 * Validates the lines against the catalogue and computes their amounts.
 * The unit factor and tax rate are copied onto the line so later catalogue
 * changes don't alter the document.
 */
async function buildLines(tx: Db, dto: SalesOrderDto) {
  const ids = [...new Set(dto.lines.map((l) => l.productId))];
  const [products, company] = await Promise.all([
    tx.product.findMany({
      where: { id: { in: ids } },
      include: { taxRate: true, baseUnit: true, units: { include: { unit: true } } },
    }),
    tx.companySettings.findUnique({ where: { id: 1 }, include: { defaultTaxRate: true } }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));

  const lines = dto.lines.map((l, i) => {
    const p = byId.get(l.productId);
    const at = `Line ${i + 1}`;
    if (!p) throw new BadRequestException(`${at}: product not found`);
    if (!p.isActive) throw new BadRequestException(`${at}: ${p.sku} is inactive`);
    let factor: Prisma.Decimal;
    let unitCode: string;
    if (l.unitId === p.baseUnitId) {
      factor = D(1);
      unitCode = p.baseUnit.code;
    } else {
      const pu = p.units.find((u) => u.unitId === l.unitId);
      if (!pu || !pu.forSale) {
        throw new BadRequestException(`${at}: ${p.sku} is not sold in this unit`);
      }
      factor = pu.factor;
      unitCode = pu.unit.code;
    }
    const taxRate =
      l.taxRate ?? (p.taxRate?.rate ?? company?.defaultTaxRate?.rate ?? ZERO).toString();
    const discountPct = l.discountPct ?? '0';
    const amounts = lineAmounts({
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discountPct,
      taxRate,
    });
    return {
      create: {
        lineNo: i + 1,
        productId: p.id,
        unitId: l.unitId,
        unitFactor: factor,
        quantity: D(l.quantity),
        unitPrice: D(l.unitPrice),
        discountPct: D(discountPct),
        taxRate: D(taxRate),
        lineTotal: amounts.net,
      } satisfies Prisma.SalesOrderLineUncheckedCreateWithoutSalesOrderInput,
      amounts,
      audit: {
        sku: p.sku,
        qty: l.quantity,
        unit: unitCode,
        price: l.unitPrice,
        discountPct,
        taxRate,
      },
    };
  });

  const totals = orderTotals(lines.map((l) => l.amounts));
  return {
    lines: lines.map((l) => l.create),
    totals,
    snapshot: (number: string, d: SalesOrderDto) => ({
      number,
      customerId: d.customerId,
      warehouseId: d.warehouseId,
      orderDate: d.orderDate ?? null,
      validUntil: d.validUntil ?? null,
      notes: d.notes ?? null,
      total: totals.total.toFixed(2),
      lines: lines.map((l) => l.audit),
    }),
  };
}

function storedSnapshot(
  o: Prisma.SalesOrderGetPayload<{
    include: { lines: { include: { product: true; unit: true } } };
  }>,
) {
  return {
    number: o.number,
    customerId: o.customerId,
    warehouseId: o.warehouseId,
    orderDate: isoDate(o.orderDate),
    validUntil: o.validUntil ? isoDate(o.validUntil) : null,
    notes: o.notes,
    total: o.total.toFixed(2),
    lines: o.lines.map((l) => ({
      sku: l.product.sku,
      qty: l.quantity.toString(),
      unit: l.unit.code,
      price: l.unitPrice.toString(),
      discountPct: l.discountPct.toString(),
      taxRate: l.taxRate.toString(),
    })),
  };
}

function totalsData(t: ReturnType<typeof orderTotals>) {
  return {
    subtotal: t.subtotal,
    discountTotal: t.discountTotal,
    taxTotal: t.taxTotal,
    total: t.total,
  };
}

function toDetail(o: OrderWithLines, user: RequestUser, currency: string): SalesOrderDetail {
  const seeCost = canSeeCost(user);
  let costTotal = ZERO;
  let netTotal = ZERO;
  const lines = o.lines.map((l): SalesOrderLineDto => {
    const a = lineAmounts(l);
    const row: SalesOrderLineDto = {
      id: l.id,
      lineNo: l.lineNo,
      product: { id: l.product.id, sku: l.product.sku, name: l.product.name },
      unit: l.unit,
      unitFactor: l.unitFactor.toString(),
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toString(),
      taxRate: l.taxRate.toString(),
      gross: a.gross.toFixed(2),
      discount: a.discount.toFixed(2),
      net: a.net.toFixed(2),
      tax: a.tax.toFixed(2),
      total: a.total.toFixed(2),
      deliveredQty: l.deliveredQty.toString(),
    };
    if (seeCost) {
      const m = lineMargin(a.net, l.quantity, l.unitFactor, l.product.averageCost);
      costTotal = costTotal.add(m.cost);
      netTotal = netTotal.add(a.net);
      row.cost = m.cost.toFixed(2);
      row.margin = m.margin.toFixed(2);
      row.marginPct = m.marginPct?.toFixed(1) ?? null;
    }
    return row;
  });

  const editable = o.status === 'QUOTATION';
  const cancellable =
    (o.status === 'QUOTATION' || o.status === 'CONFIRMED') &&
    o._count.deliveries === 0 &&
    o._count.invoices === 0;
  const marginTotal = netTotal.sub(costTotal);

  return {
    id: o.id,
    number: o.number,
    quotationNo: o.quotationNo,
    status: o.status,
    customer: {
      id: o.customer.id,
      code: o.customer.code,
      name: o.customer.name,
      email: o.customer.email,
      phone: o.customer.phone,
      address: o.customer.address,
      taxId: o.customer.taxId,
    },
    warehouse: { id: o.warehouse.id, code: o.warehouse.code, name: o.warehouse.name },
    orderDate: isoDate(o.orderDate),
    validUntil: o.validUntil ? isoDate(o.validUntil) : null,
    notes: o.notes,
    subtotal: o.subtotal.toFixed(2),
    discountTotal: o.discountTotal.toFixed(2),
    taxTotal: o.taxTotal.toFixed(2),
    total: o.total.toFixed(2),
    confirmedAt: o.confirmedAt?.toISOString() ?? null,
    creditOverride: o.creditOverride,
    currency,
    createdBy: o.createdBy,
    createdAt: o.createdAt.toISOString(),
    lines,
    ...(seeCost
      ? {
          costTotal: costTotal.toFixed(2),
          marginTotal: marginTotal.toFixed(2),
          marginPct: marginPct(netTotal, marginTotal)?.toFixed(1) ?? null,
        }
      : {}),
    can: {
      edit: editable && user.permissions.has('sales.order.write'),
      confirm: editable && user.permissions.has('sales.order.confirm'),
      cancel: cancellable && user.permissions.has('sales.order.confirm'),
    },
  };
}

/** A DATE column as yyyy-mm-dd (Prisma returns it at UTC midnight). */
export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today as a DATE value (the server's local calendar day). */
function todayDate(): Date {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
}
