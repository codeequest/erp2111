/**
 * Pure business rules of quotations / sales orders (no database): status transitions,
 * credit-limit check, stock check, line pricing and margins. Unit-tested in sales-rules.spec.ts.
 */
import { Prisma, SalesOrderStatus } from '@prisma/client';
import type { SalesCreditCheck, SalesStockShortage } from '@erp/shared';
import { computeTotals, D, DocumentDiscount, DocumentTotals, round2, round4 } from '../../common/document-totals';

type Dec = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

// ── Status transitions ──────────────────────────────────────────────────────

export type SalesAction = 'edit' | 'confirm' | 'cancel';

/**
 * QUOTATION → CONFIRMED → PARTIALLY_DELIVERED → DELIVERED, and → CANCELLED.
 *  - edit / confirm: only a quotation (a confirmed order is immutable)
 *  - cancel: a quotation, or a confirmed order with nothing delivered nor invoiced
 */
export function canTransition(
  status: SalesOrderStatus,
  action: SalesAction,
  opts: { hasDeliveries?: boolean; hasInvoices?: boolean } = {},
): boolean {
  switch (action) {
    case 'edit':
    case 'confirm':
      return status === 'QUOTATION';
    case 'cancel':
      if (status === 'QUOTATION') return true;
      return status === 'CONFIRMED' && !opts.hasDeliveries && !opts.hasInvoices;
  }
}

// ── Credit limit ────────────────────────────────────────────────────────────

/** null when within the limit (or no limit); otherwise the figures of the refusal. */
export function checkCredit(
  creditLimit: Dec | null,
  balance: Dec,
  orderTotal: Dec,
): SalesCreditCheck | null {
  if (creditLimit === null) return null;
  const projected = balance.add(orderTotal);
  if (projected.lte(creditLimit)) return null;
  return {
    creditLimit: creditLimit.toFixed(2),
    balance: balance.toFixed(2),
    orderTotal: orderTotal.toFixed(2),
    projected: projected.toFixed(2),
    excess: projected.sub(creditLimit).toFixed(2),
  };
}

// ── Stock ───────────────────────────────────────────────────────────────────

export interface StockNeedLine {
  productId: string;
  sku: string;
  name: string;
  unitCode: string;
  quantity: Dec;
  unitFactor: Dec;
}

/**
 * Sums the base quantity needed per product and compares it with what is available
 * (on hand minus reserved by other open orders). Returns the shortages (empty = OK).
 */
export function findShortages(
  lines: StockNeedLine[],
  available: Map<string, Dec>,
): SalesStockShortage[] {
  const need = new Map<string, { line: StockNeedLine; qty: Dec }>();
  for (const l of lines) {
    const base = l.quantity.mul(l.unitFactor);
    const cur = need.get(l.productId);
    if (cur) cur.qty = cur.qty.add(base);
    else need.set(l.productId, { line: l, qty: base });
  }
  const out: SalesStockShortage[] = [];
  for (const [productId, { line, qty }] of need) {
    const avail = available.get(productId) ?? ZERO;
    if (qty.gt(avail)) {
      out.push({
        productId,
        sku: line.sku,
        name: line.name,
        unitCode: line.unitCode,
        required: round4(qty).toString(),
        available: round4(avail).toString(),
      });
    }
  }
  return out;
}

// ── Lines, totals, margins ──────────────────────────────────────────────────

export interface PricedLineInput {
  quantity: Dec;
  unitPrice: Dec;
  discountPct: Dec;
  taxRate: Dec;
  unitFactor: Dec;
  /** Cost per base unit */
  unitCost: Dec;
}

export function documentTotals(lines: PricedLineInput[], discount: DocumentDiscount | null): DocumentTotals {
  return computeTotals(
    lines.map((l) => ({
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      taxRate: l.taxRate,
    })),
    discount,
  );
}

export interface LineMargin {
  lineCost: Dec;
  margin: Dec;
  marginPercent: Dec | null;
}

/** Margin on the net sale of the line (after line and document discounts, excl. tax). */
export function lineMargin(line: PricedLineInput, netSale: Dec): LineMargin {
  const lineCost = round2(line.unitCost.mul(line.unitFactor).mul(line.quantity));
  const margin = netSale.sub(lineCost);
  return { lineCost, margin, marginPercent: percentOf(margin, netSale) };
}

export function percentOf(part: Dec, whole: Dec): Dec | null {
  if (whole.isZero()) return null;
  return part.div(whole).mul(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Default line price: sale price (base unit) x unit factor, 4 decimals. */
export function defaultUnitPrice(salePrice: Dec, factor: Dec): Dec {
  return round4(salePrice.mul(factor));
}

/** Cost per base unit used for margins: average cost, else purchase price. */
export function currentUnitCost(averageCost: Dec, purchasePrice: Dec): Dec {
  return averageCost.gt(0) ? averageCost : purchasePrice;
}

/** Removes every cost / margin field from a detail when the user lacks inventory.cost.view. */
export function stripCosts<
  T extends { lines: object[]; costTotal?: unknown; marginTotal?: unknown; marginPercent?: unknown },
>(detail: T): T {
  const copy = { ...detail };
  delete copy.costTotal;
  delete copy.marginTotal;
  delete copy.marginPercent;
  copy.lines = detail.lines.map((l) => {
    const { unitCost, lineCost, margin, marginPercent, ...rest } = l as Record<string, unknown>;
    void unitCost;
    void lineCost;
    void margin;
    void marginPercent;
    return rest;
  });
  return copy;
}

export { D };
