/**
 * Pure goods-receipt and three-way-match rules (no database). Unit-tested in receipt-rules.spec.ts.
 */
import { Prisma } from '@prisma/client';
import type { PoStatus, ThreeWayStatus } from '@erp/shared';
import { D, Num, round2, round4 } from '../../common/document-totals';

const ZERO = new Prisma.Decimal(0);

export class ReceiptRuleError extends Error {
  constructor(
    message: string,
    /** 'status' -> 409, 'over' -> 422, 'input' -> 400 */
    readonly kind: 'status' | 'over' | 'input',
  ) {
    super(message);
  }
}

/** PO unit price after the line discount, before tax (in the PO line unit). */
export function poNetPrice(unitPrice: Num, discountPct: Num): Prisma.Decimal {
  return D(unitPrice).mul(D(100).sub(D(discountPct))).div(100);
}

/** Cost per base unit = net price / unit factor, 4 decimals. */
export function baseUnitCost(unitPrice: Num, discountPct: Num, unitFactor: Num): Prisma.Decimal {
  const factor = D(unitFactor);
  if (!factor.gt(0)) throw new ReceiptRuleError('Invalid unit factor on the order line', 'input');
  return round4(poNetPrice(unitPrice, discountPct).div(factor));
}

export interface ReceivablePoLine {
  id: string;
  lineNo: number;
  productId: string;
  productLabel: string;
  quantity: Num;
  receivedQty: Num;
  unitFactor: Num;
  unitPrice: Num;
  discountPct: Num;
}

export interface ReceiptRequestLine {
  purchaseOrderLineId: string;
  quantity: Num;
}

export interface PlannedReceiptLine {
  purchaseOrderLineId: string;
  productId: string;
  /** PO line unit */
  quantity: Prisma.Decimal;
  /** quantity x factor, 4 decimals */
  baseQuantity: Prisma.Decimal;
  /** per base unit */
  unitCost: Prisma.Decimal;
  /** receivedQty after this receipt */
  newReceivedQty: Prisma.Decimal;
}

export interface ReceiptPlan {
  lines: PlannedReceiptLine[];
  /** PO status after the receipt */
  status: PoStatus;
}

export const RECEIVABLE_PO_STATUSES: PoStatus[] = ['CONFIRMED', 'PARTIALLY_RECEIVED'];

/**
 * Checks a receipt request against the PO and computes stock quantities, costs and the new
 * PO status. Throws ReceiptRuleError (status / over-receipt / bad input).
 */
export function planReceipt(
  poStatus: PoStatus,
  poLines: ReceivablePoLine[],
  request: ReceiptRequestLine[],
): ReceiptPlan {
  if (!RECEIVABLE_PO_STATUSES.includes(poStatus)) {
    throw new ReceiptRuleError(
      `Only confirmed or partially received purchase orders can be received (status: ${poStatus})`,
      'status',
    );
  }
  if (request.length === 0) throw new ReceiptRuleError('A receipt needs at least one line', 'input');

  const byId = new Map(poLines.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const received = new Map(poLines.map((l) => [l.id, D(l.receivedQty)]));

  const lines = request.map((r) => {
    const line = byId.get(r.purchaseOrderLineId);
    if (!line) throw new ReceiptRuleError('This line does not belong to the purchase order', 'input');
    if (seen.has(line.id)) {
      throw new ReceiptRuleError(`Line ${line.lineNo} appears more than once`, 'input');
    }
    seen.add(line.id);
    const qty = D(r.quantity);
    if (!qty.gt(0)) {
      throw new ReceiptRuleError(`Quantity of "${line.productLabel}" must be greater than 0`, 'input');
    }
    const remaining = D(line.quantity).sub(D(line.receivedQty));
    if (qty.gt(remaining)) {
      throw new ReceiptRuleError(
        `Cannot receive ${qty.toString()} of "${line.productLabel}": only ${Prisma.Decimal.max(remaining, ZERO).toString()} left to receive`,
        'over',
      );
    }
    const newReceivedQty = D(line.receivedQty).add(qty);
    received.set(line.id, newReceivedQty);
    return {
      purchaseOrderLineId: line.id,
      productId: line.productId,
      quantity: qty,
      baseQuantity: round4(qty.mul(D(line.unitFactor))),
      unitCost: baseUnitCost(line.unitPrice, line.discountPct, line.unitFactor),
      newReceivedQty,
    };
  });

  const complete = poLines.every((l) => (received.get(l.id) ?? ZERO).gte(D(l.quantity)));
  return { lines, status: complete ? 'RECEIVED' : 'PARTIALLY_RECEIVED' };
}

// ── Three-way match ──────────────────────────────────────────────────────────

export interface ThreeWayInputLine {
  orderedQty: Num;
  receivedQty: Num;
  unitPrice: Num;
  discountPct: Num;
  /** Lines of POSTED / PARTIALLY_PAID / PAID bills linked to this PO line */
  billed: { quantity: Num; lineSubtotal: Num }[];
  /** Quantities on DRAFT bills */
  draftQty?: Num;
}

export interface ThreeWayComputed {
  orderedQty: Prisma.Decimal;
  receivedQty: Prisma.Decimal;
  billedQty: Prisma.Decimal;
  draftBilledQty: Prisma.Decimal;
  poNetPrice: Prisma.Decimal;
  orderedAmount: Prisma.Decimal;
  receivedAmount: Prisma.Decimal;
  billedAmount: Prisma.Decimal;
  qtyVariance: Prisma.Decimal;
  priceVariance: Prisma.Decimal;
  status: ThreeWayStatus;
}

export function threeWayLine(input: ThreeWayInputLine): ThreeWayComputed {
  const orderedQty = D(input.orderedQty);
  const receivedQty = D(input.receivedQty);
  const net = poNetPrice(input.unitPrice, input.discountPct);
  const billedQty = input.billed.reduce((s, b) => s.add(D(b.quantity)), ZERO);
  const billedAmount = input.billed.reduce((s, b) => s.add(D(b.lineSubtotal)), ZERO);
  const priceVariance = round2(billedAmount.sub(billedQty.mul(net)));
  const qtyVariance = billedQty.sub(receivedQty);

  let status: ThreeWayStatus;
  if (billedQty.gt(receivedQty)) status = 'OVER_BILLED';
  else if (priceVariance.abs().gte('0.01')) status = 'PRICE_VARIANCE';
  else if (receivedQty.lt(orderedQty)) status = 'TO_RECEIVE';
  else if (billedQty.lt(receivedQty)) status = 'TO_BILL';
  else status = 'MATCHED';

  return {
    orderedQty,
    receivedQty,
    billedQty,
    draftBilledQty: D(input.draftQty ?? 0),
    poNetPrice: round4(net),
    orderedAmount: round2(orderedQty.mul(net)),
    receivedAmount: round2(receivedQty.mul(net)),
    billedAmount: round2(billedAmount),
    qtyVariance,
    priceVariance,
    status,
  };
}

export function threeWayHasVariance(statuses: ThreeWayStatus[]): boolean {
  return statuses.some((s) => s === 'OVER_BILLED' || s === 'PRICE_VARIANCE');
}
