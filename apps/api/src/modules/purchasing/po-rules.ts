/**
 * Pure purchasing rules (no database): purchase order status transitions,
 * line pricing, suggested quantities and supplier grouping. Unit-tested in po-rules.spec.ts.
 */
import { Prisma } from '@prisma/client';
import type {
  PoStatus,
  PoSuggestionGroup,
  PoSuggestionLine,
  PoSuggestionSource,
  SupplierRef,
  UnitRef,
} from '@erp/shared';
import { D, Num, round2, round4 } from '../../common/document-totals';

const ZERO = new Prisma.Decimal(0);

// ── Status transitions ───────────────────────────────────────────────────────

export type PoAction = 'edit' | 'confirm' | 'cancel';

/**
 * Why `action` is not allowed on a PO in `status`, or null when it is.
 *  - edit:    only drafts (confirmed documents are immutable)
 *  - confirm: DRAFT -> CONFIRMED
 *  - cancel:  DRAFT | CONFIRMED -> CANCELLED, and only when nothing was received
 */
export function poActionError(status: PoStatus, action: PoAction, receivedAnything = false): string | null {
  switch (action) {
    case 'edit':
      return status === 'DRAFT' ? null : `Only draft purchase orders can be changed (status: ${status})`;
    case 'confirm':
      return status === 'DRAFT' ? null : `Only draft purchase orders can be confirmed (status: ${status})`;
    case 'cancel':
      if (status !== 'DRAFT' && status !== 'CONFIRMED') {
        return `A purchase order in status ${status} cannot be cancelled`;
      }
      return receivedAnything
        ? 'Goods were already received on this purchase order; it cannot be cancelled'
        : null;
  }
}

/** Status after a successful action. */
export function poNextStatus(status: PoStatus, action: PoAction): PoStatus {
  if (action === 'confirm') return 'CONFIRMED';
  if (action === 'cancel') return 'CANCELLED';
  return status;
}

/** Actions the UI may offer for a status (permissions are checked separately). */
export function poAllowedActions(status: PoStatus, receivedAnything: boolean) {
  return {
    canEdit: poActionError(status, 'edit') === null,
    canConfirm: poActionError(status, 'confirm') === null,
    canCancel: poActionError(status, 'cancel', receivedAnything) === null,
  };
}

// ── Lines ────────────────────────────────────────────────────────────────────

export interface PoPricingProduct {
  id: string;
  name: string;
  isActive: boolean;
  baseUnitId: string;
  purchasePrice: Num;
  /** Tax % of the product's tax rate, null without one */
  taxRate: Num | null;
  /** Pack units usable for purchasing (ProductUnit.forPurchase) */
  purchaseUnits: { unitId: string; factor: Num }[];
}

export interface PoLineRequest {
  productId: string;
  unitId?: string;
  quantity: Num;
  unitPrice?: Num | null;
  discountPct?: Num | null;
}

export interface ResolvedPoLine {
  productId: string;
  unitId: string;
  unitFactor: Prisma.Decimal;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountPct: Prisma.Decimal;
  taxRate: Prisma.Decimal;
}

export class PoLineError extends Error {}

/**
 * Turns a requested line into what is stored: unit = base unit (factor 1) or a purchase
 * pack unit (factor copied), default price = purchasePrice x factor, tax % copied.
 * Throws PoLineError with a readable message.
 */
export function resolvePoLine(req: PoLineRequest, product: PoPricingProduct | undefined): ResolvedPoLine {
  if (!product) throw new PoLineError(`Product ${req.productId} does not exist`);
  if (!product.isActive) throw new PoLineError(`Product "${product.name}" is inactive`);

  const unitId = req.unitId ?? product.baseUnitId;
  let factor: Prisma.Decimal;
  if (unitId === product.baseUnitId) {
    factor = D(1);
  } else {
    const pack = product.purchaseUnits.find((u) => u.unitId === unitId);
    if (!pack) throw new PoLineError(`This unit cannot be used to buy "${product.name}"`);
    factor = D(pack.factor);
  }

  const quantity = D(req.quantity);
  if (!quantity.gt(0)) throw new PoLineError(`Quantity of "${product.name}" must be greater than 0`);
  const discountPct = D(req.discountPct ?? 0);
  if (discountPct.lt(0) || discountPct.gt(100)) {
    throw new PoLineError(`Discount of "${product.name}" must be between 0 and 100`);
  }
  const unitPrice =
    req.unitPrice === undefined || req.unitPrice === null || req.unitPrice === ''
      ? round4(D(product.purchasePrice).mul(factor))
      : D(req.unitPrice);
  if (unitPrice.lt(0)) throw new PoLineError(`Price of "${product.name}" cannot be negative`);

  return {
    productId: product.id,
    unitId,
    unitFactor: factor,
    quantity,
    unitPrice,
    discountPct,
    taxRate: D(product.taxRate ?? 0),
  };
}

// ── Suggested orders ─────────────────────────────────────────────────────────

/** ceil(minStock - stock - onOrder) in the base unit; 0 when nothing is needed. */
export function suggestedQuantity(minStock: Num, stock: Num, onOrder: Num = 0): Prisma.Decimal {
  const missing = D(minStock).sub(D(stock)).sub(D(onOrder));
  if (!missing.gt(0)) return ZERO;
  return missing.toDecimalPlaces(0, Prisma.Decimal.ROUND_UP);
}

export interface SuggestionCandidate {
  product: { id: string; sku: string; name: string };
  unit: UnitRef;
  minStock: Num;
  stock: Num;
  onOrder: Num;
  purchasePrice: Num;
  taxRate: Num | null;
  /** Active preferred supplier, or null */
  preferredSupplier: SupplierRef | null;
  /** Active supplier of the latest non-cancelled PO containing the product, or null */
  lastOrderSupplier: SupplierRef | null;
}

/**
 * Keeps the products below their minimum (stock + on order < minStock), computes the
 * quantity and groups them by supplier: preferred supplier, else the supplier of the last
 * PO, else the "no supplier" group (supplier null). Groups sorted by supplier name, the
 * "no supplier" group last; lines sorted by product name.
 */
export function buildSuggestionGroups(candidates: SuggestionCandidate[]): PoSuggestionGroup[] {
  const groups = new Map<string, PoSuggestionGroup>();
  for (const c of candidates) {
    if (!D(c.minStock).gt(0)) continue;
    const qty = suggestedQuantity(c.minStock, c.stock, c.onOrder);
    if (!qty.gt(0)) continue;

    let supplier: SupplierRef | null = null;
    let source: PoSuggestionSource = 'none';
    if (c.preferredSupplier) {
      supplier = c.preferredSupplier;
      source = 'preferred';
    } else if (c.lastOrderSupplier) {
      supplier = c.lastOrderSupplier;
      source = 'last_order';
    }

    const price = D(c.purchasePrice);
    const line: PoSuggestionLine = {
      product: c.product,
      unit: c.unit,
      stockOnHand: D(c.stock).toString(),
      onOrder: D(c.onOrder).toString(),
      minStock: D(c.minStock).toString(),
      suggestedQty: qty.toString(),
      unitPrice: price.toString(),
      taxRate: D(c.taxRate ?? 0).toString(),
      lineSubtotal: round2(qty.mul(price)).toFixed(2),
      source,
    };
    const key = supplier?.id ?? '';
    let group = groups.get(key);
    if (!group) {
      group = { supplier, lines: [], estimatedSubtotal: '0.00' };
      groups.set(key, group);
    }
    group.lines.push(line);
  }

  const result = [...groups.values()];
  for (const g of result) {
    g.lines.sort((a, b) => a.product.name.localeCompare(b.product.name));
    g.estimatedSubtotal = g.lines
      .reduce((sum, l) => sum.add(D(l.lineSubtotal)), ZERO)
      .toFixed(2);
  }
  return result.sort((a, b) => {
    if (!a.supplier) return 1;
    if (!b.supplier) return -1;
    return a.supplier.name.localeCompare(b.supplier.name);
  });
}

// ── Supplier codes ───────────────────────────────────────────────────────────

export const SUPPLIER_CODE_PREFIX = 'SUP-';

/** Next automatic code after the existing ones, e.g. ["SUP-00007", "ACME"] -> "SUP-00008". */
export function nextSupplierCode(existing: string[]): string {
  const re = /^SUP-(\d+)$/;
  const max = existing.reduce((m, code) => {
    const n = re.exec(code)?.[1];
    return n ? Math.max(m, Number(n)) : m;
  }, 0);
  return `${SUPPLIER_CODE_PREFIX}${String(max + 1).padStart(5, '0')}`;
}

// ── Dates ────────────────────────────────────────────────────────────────────

/** "2026-11-23" -> Date at UTC midnight (how Prisma stores @db.Date). */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Date column -> "YYYY-MM-DD". */
export function formatDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today in server local time as YYYY-MM-DD. */
export function todayDateOnly(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
