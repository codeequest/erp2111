/**
 * Pure rules of deliveries and customer returns (no database). Unit-tested in deliveries-rules.spec.ts.
 * Quantities are in the sales order line unit unless the name says "base".
 */
import { Prisma, SalesOrderStatus } from '@prisma/client';
import { D, Num, round2, round4 } from '../../common/document-totals';

type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

export const DELIVERABLE_STATUSES: SalesOrderStatus[] = ['CONFIRMED', 'PARTIALLY_DELIVERED'];
export const RETURNABLE_STATUSES: SalesOrderStatus[] = ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED'];

const pos = (v: Dec) => (v.gt(0) ? v : ZERO);

/** Order status from its lines' (net) delivered quantities. */
export function orderStatusFromLines(lines: { quantity: Num; deliveredQty: Num }[]): SalesOrderStatus {
  if (lines.length && lines.every((l) => D(l.deliveredQty).gte(D(l.quantity)))) return 'DELIVERED';
  if (lines.some((l) => D(l.deliveredQty).gt(0))) return 'PARTIALLY_DELIVERED';
  return 'CONFIRMED';
}

export function remainingToDeliver(ordered: Num, delivered: Num): Dec {
  return pos(D(ordered).sub(D(delivered)));
}

export interface QtyRequest {
  salesOrderLineId: string;
  quantity: Num;
}

export interface QtyCheckResult {
  /** Requested quantities > 0, summed per order line */
  wanted: Map<string, Dec>;
  /** Lines not on the order */
  unknown: string[];
  /** Lines above the maximum */
  over: { salesOrderLineId: string; requested: string; max: string }[];
}

/**
 * Sums the requested quantities per order line (0 skipped) and compares them with the
 * maximum allowed per line (remaining to deliver, or returnable).
 */
export function checkQuantities(requests: QtyRequest[], max: Map<string, Dec>): QtyCheckResult {
  const wanted = new Map<string, Dec>();
  const unknown: string[] = [];
  for (const r of requests) {
    const q = D(r.quantity);
    if (q.isZero()) continue;
    if (!max.has(r.salesOrderLineId)) {
      unknown.push(r.salesOrderLineId);
      continue;
    }
    wanted.set(r.salesOrderLineId, (wanted.get(r.salesOrderLineId) ?? ZERO).add(q));
  }
  const over: QtyCheckResult['over'] = [];
  for (const [id, q] of wanted) {
    const m = max.get(id)!;
    if (q.gt(m)) over.push({ salesOrderLineId: id, requested: q.toString(), max: m.toString() });
  }
  return { wanted, unknown, over };
}

/** Base quantity of a line quantity, rounded like the stock ledger (4 decimals). */
export function toBase(qty: Num, unitFactor: Num): Dec {
  return round4(D(qty).mul(D(unitFactor)));
}

/** Line-unit quantity of a base quantity. */
export function fromBase(baseQty: Num, unitFactor: Num): Dec {
  const f = D(unitFactor);
  return f.gt(0) ? round4(D(baseQty).div(f)) : D(baseQty);
}

/**
 * Value a return is taken back at, per base unit: the weighted average cost of the line's
 * deliveries, else the current average cost.
 */
export function returnUnitCost(deliveries: { baseQty: Num; unitCost: Num }[], currentCost: Num): Dec {
  let qty = ZERO;
  let value = ZERO;
  for (const d of deliveries) {
    qty = qty.add(D(d.baseQty));
    value = value.add(D(d.baseQty).mul(D(d.unitCost)));
  }
  return qty.gt(0) ? round4(value.div(qty)) : round4(D(currentCost));
}

/** Net fraction kept by a document discount: 1 - pct / 100, or 1 - amount / subtotal. */
export function documentDiscountFactor(
  type: 'PERCENT' | 'AMOUNT' | null | undefined,
  value: Num,
  subtotal: Num,
): Dec {
  const v = D(value);
  if (!type || !v.gt(0)) return D(1);
  if (type === 'PERCENT') return pos(D(1).sub(v.div(100)));
  const s = D(subtotal);
  if (!s.gt(0)) return D(1);
  return pos(D(1).sub(Prisma.Decimal.min(v, s).div(s)));
}

/**
 * Net price per BASE unit of an order line (after line discount and the document discount),
 * excl. tax — stored on CustomerReturnLine.unitPrice.
 */
export function netBaseUnitPrice(unitPrice: Num, discountPct: Num, unitFactor: Num, docFactor: Num): Dec {
  const f = D(unitFactor).gt(0) ? D(unitFactor) : D(1);
  return round4(
    D(unitPrice).mul(D(100).sub(D(discountPct))).div(100).mul(D(docFactor)).div(f),
  );
}

/** Net price per line unit (line and document discounts folded in), for a credit note without invoice. */
export function netLineUnitPrice(unitPrice: Num, discountPct: Num, docFactor: Num): Dec {
  return round4(D(unitPrice).mul(D(100).sub(D(discountPct))).div(100).mul(D(docFactor)));
}

/**
 * Quantity of a return line to credit (line unit): what the customer was billed for and does
 * not keep any more, capped by the returned quantity.
 *   billed = posted invoiced - already credited for returns; kept = net delivered after the return.
 */
export function creditableQty(returned: Num, postedInvoiced: Num, returnCredited: Num, keptAfter: Num): Dec {
  const over = D(postedInvoiced).sub(D(returnCredited)).sub(D(keptAfter));
  return Prisma.Decimal.min(D(returned), pos(over));
}

/** Upper bound of a credit note total (no document discount), to check an invoice's remaining credit. */
export function creditEstimate(lines: { quantity: Num; unitPrice: Num; discountPct: Num; taxRate: Num }[]): Dec {
  return lines.reduce((sum, l) => {
    const sub = round2(D(l.quantity).mul(D(l.unitPrice)).mul(D(100).sub(D(l.discountPct))).div(100));
    return sum.add(sub).add(round2(sub.mul(D(l.taxRate)).div(100)));
  }, ZERO);
}

/** Value of a return line: base quantity x net unit price, plus tax. */
export function returnLineTotals(baseQty: Num, unitPrice: Num, taxRate: Num) {
  const lineSubtotal = round2(D(baseQty).mul(D(unitPrice)));
  const lineTax = round2(lineSubtotal.mul(D(taxRate)).div(100));
  return { lineSubtotal, lineTax, lineTotal: lineSubtotal.add(lineTax) };
}
