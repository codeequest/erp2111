/**
 * Pure supplier-bill rules (no database). Unit-tested in bills-rules.spec.ts.
 */
import { Prisma } from '@prisma/client';
import type { BillStatus } from '@erp/shared';
import { D, Num, round4 } from '../../common/document-totals';

export type BillAction = 'edit' | 'post' | 'cancel';

export const DRAFT_NUMBER_PREFIX = 'DRAFT-';

/**
 * Why `action` is not allowed, or null when it is.
 *  - edit / post: DRAFT only (posted bills are immutable)
 *  - cancel: DRAFT or POSTED, and only when no payment is allocated
 */
export function billActionError(status: BillStatus, action: BillAction, amountPaid: Num = 0): string | null {
  switch (action) {
    case 'edit':
      return status === 'DRAFT' ? null : `Only draft bills can be changed (status: ${status})`;
    case 'post':
      return status === 'DRAFT' ? null : `Only draft bills can be posted (status: ${status})`;
    case 'cancel':
      if (status !== 'DRAFT' && status !== 'POSTED') return `A bill in status ${status} cannot be cancelled`;
      return D(amountPaid).gt(0) ? 'A payment is allocated to this bill; it cannot be cancelled' : null;
  }
}

export function billAllowedActions(status: BillStatus, amountPaid: Num) {
  return {
    canEdit: billActionError(status, 'edit') === null,
    canPost: billActionError(status, 'post') === null,
    canCancel: billActionError(status, 'cancel', amountPaid) === null,
  };
}

/** Due date = issue date + payment term days (dates at UTC midnight). */
export function billDueDate(issueDate: Date, paymentTermDays: number): Date {
  return new Date(issueDate.getTime() + Math.max(0, paymentTermDays) * 86_400_000);
}

export class BillLineError extends Error {}

export interface BillLineRequest {
  purchaseOrderLineId?: string | null;
  productId?: string | null;
  description?: string | null;
  quantity: Num;
  unitPrice?: Num | null;
  discountPct?: Num | null;
  taxRateId?: string | null;
}

export interface BillPoLineSource {
  id: string;
  purchaseOrderId: string;
  productId: string;
  productName: string;
  unitFactor: Num;
  unitPrice: Num;
  discountPct: Num;
  taxRate: Num;
}

export interface BillProductSource {
  id: string;
  name: string;
  purchasePrice: Num;
  taxRateId: string | null;
}

export interface BillLineContext {
  purchaseOrderId: string | null;
  poLines: Map<string, BillPoLineSource>;
  products: Map<string, BillProductSource>;
  /** Active tax rates: id -> % */
  taxRates: Map<string, Num>;
}

export interface ResolvedBillLine {
  purchaseOrderLineId: string | null;
  productId: string | null;
  description: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountPct: Prisma.Decimal;
  taxRateId: string | null;
  taxRate: Prisma.Decimal;
  unitFactor: Prisma.Decimal;
  /** Net price per base unit */
  unitCost: Prisma.Decimal;
}

const blank = (v: unknown) => v === undefined || v === null || v === '';

export function resolveBillLine(req: BillLineRequest, ctx: BillLineContext, index: number): ResolvedBillLine {
  const label = `Line ${index + 1}`;
  const quantity = D(req.quantity);
  if (!quantity.gt(0)) throw new BillLineError(`${label}: quantity must be greater than 0`);
  const discountPct = blank(req.discountPct) ? null : D(req.discountPct as Num);
  if (discountPct && (discountPct.lt(0) || discountPct.gt(100))) {
    throw new BillLineError(`${label}: discount must be between 0 and 100`);
  }
  let taxRate: Prisma.Decimal | null = null;
  if (!blank(req.taxRateId)) {
    const rate = ctx.taxRates.get(req.taxRateId as string);
    if (rate === undefined) throw new BillLineError(`${label}: unknown or inactive tax rate`);
    taxRate = D(rate);
  }

  let base: Omit<ResolvedBillLine, 'quantity' | 'unitCost'>;
  if (!blank(req.purchaseOrderLineId)) {
    const pl = ctx.poLines.get(req.purchaseOrderLineId as string);
    if (!pl || !ctx.purchaseOrderId || pl.purchaseOrderId !== ctx.purchaseOrderId) {
      throw new BillLineError(`${label}: the order line does not belong to the bill's purchase order`);
    }
    base = {
      purchaseOrderLineId: pl.id,
      productId: pl.productId,
      description: blank(req.description) ? pl.productName : String(req.description),
      unitPrice: blank(req.unitPrice) ? D(pl.unitPrice) : D(req.unitPrice as Num),
      discountPct: discountPct ?? D(pl.discountPct),
      taxRateId: blank(req.taxRateId) ? null : (req.taxRateId as string),
      taxRate: taxRate ?? D(pl.taxRate),
      unitFactor: D(pl.unitFactor),
    };
  } else if (!blank(req.productId)) {
    const p = ctx.products.get(req.productId as string);
    if (!p) throw new BillLineError(`${label}: product not found`);
    const taxRateId = blank(req.taxRateId) ? p.taxRateId : (req.taxRateId as string);
    base = {
      purchaseOrderLineId: null,
      productId: p.id,
      description: blank(req.description) ? p.name : String(req.description),
      unitPrice: blank(req.unitPrice) ? D(p.purchasePrice) : D(req.unitPrice as Num),
      discountPct: discountPct ?? D(0),
      taxRateId,
      taxRate: taxRate ?? D((taxRateId && ctx.taxRates.get(taxRateId)) ?? 0),
      unitFactor: D(1),
    };
  } else {
    if (blank(req.description)) throw new BillLineError(`${label}: a description is required without product`);
    if (blank(req.unitPrice)) throw new BillLineError(`${label}: a unit price is required without product`);
    base = {
      purchaseOrderLineId: null,
      productId: null,
      description: String(req.description),
      unitPrice: D(req.unitPrice as Num),
      discountPct: discountPct ?? D(0),
      taxRateId: blank(req.taxRateId) ? null : (req.taxRateId as string),
      taxRate: taxRate ?? D(0),
      unitFactor: D(1),
    };
  }
  if (base.unitPrice.lt(0)) throw new BillLineError(`${label}: the price cannot be negative`);
  const net = base.unitPrice.mul(D(100).sub(base.discountPct)).div(100);
  return { ...base, quantity, unitCost: round4(net.div(base.unitFactor)) };
}
