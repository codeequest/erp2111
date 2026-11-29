import { Prisma } from '@prisma/client';

type Num = Prisma.Decimal | string | number;
const D = (v: Num) => new Prisma.Decimal(v);
const ZERO = new Prisma.Decimal(0);
/** Amounts are stored with 2 decimals (DECIMAL(18,2)); half-up like a till. */
export const money = (v: Prisma.Decimal) => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface LineAmounts {
  /** quantity × unitPrice */
  gross: Prisma.Decimal;
  discount: Prisma.Decimal;
  /** gross − discount: the line total excluding tax (stored as line_total) */
  net: Prisma.Decimal;
  tax: Prisma.Decimal;
  /** net + tax */
  total: Prisma.Decimal;
}

/**
 * One order line. Each amount is rounded on its own, and the order totals are
 * the sums of the rounded line amounts, so the lines always add up to the
 * printed totals.
 */
export function lineAmounts(l: {
  quantity: Num;
  unitPrice: Num;
  discountPct: Num;
  taxRate: Num;
}): LineAmounts {
  const gross = money(D(l.quantity).mul(l.unitPrice));
  const discount = money(gross.mul(l.discountPct).div(100));
  const net = gross.sub(discount);
  const tax = money(net.mul(l.taxRate).div(100));
  return { gross, discount, net, tax, total: net.add(tax) };
}

export interface OrderTotals {
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  total: Prisma.Decimal;
}

export function orderTotals(lines: LineAmounts[]): OrderTotals {
  const sum = (k: keyof LineAmounts) => lines.reduce((s, l) => s.add(l[k]), ZERO);
  const subtotal = sum('gross');
  const discountTotal = sum('discount');
  const taxTotal = sum('tax');
  return { subtotal, discountTotal, taxTotal, total: subtotal.sub(discountTotal).add(taxTotal) };
}

/**
 * Margin of a line at the product's current average cost.
 * `averageCost` is per base unit; `unitFactor` converts the line unit to it.
 */
export function lineMargin(
  net: Prisma.Decimal,
  quantity: Num,
  unitFactor: Num,
  averageCost: Num,
): { cost: Prisma.Decimal; margin: Prisma.Decimal; marginPct: Prisma.Decimal | null } {
  const cost = money(D(quantity).mul(unitFactor).mul(averageCost));
  const margin = net.sub(cost);
  return { cost, margin, marginPct: marginPct(net, margin) };
}

export function marginPct(net: Prisma.Decimal, margin: Prisma.Decimal): Prisma.Decimal | null {
  return net.isZero() ? null : margin.div(net).mul(100).toDecimalPlaces(1);
}

/** Base-unit quantity of a line. */
export function baseQty(quantity: Num, unitFactor: Num): Prisma.Decimal {
  return D(quantity).mul(unitFactor);
}

/** Per-product shortage: required − available, never below 0. */
export function shortage(required: Prisma.Decimal, available: Prisma.Decimal): Prisma.Decimal {
  const s = required.sub(available);
  return s.isNegative() ? ZERO : s;
}

/** Credit exposure if this order is confirmed, and the excess over the limit. */
export function creditCheck(
  limit: Prisma.Decimal | null,
  balance: Prisma.Decimal,
  openOrders: Prisma.Decimal,
  thisOrder: Prisma.Decimal,
): { exposure: Prisma.Decimal; excess: Prisma.Decimal | null; ok: boolean } {
  const exposure = balance.add(openOrders).add(thisOrder);
  if (limit === null) return { exposure, excess: null, ok: true };
  const over = exposure.sub(limit);
  return over.greaterThan(0)
    ? { exposure, excess: over, ok: false }
    : { exposure, excess: null, ok: true };
}
