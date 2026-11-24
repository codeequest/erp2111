import { Prisma } from '@prisma/client';
import type { PoDetail, PoListItem, PoStatus } from '@erp/shared';
import { computeTotals } from '../../common/document-totals';
import { formatDateOnly, poAllowedActions } from './po-rules';

export const PO_LIST_INCLUDE = {
  supplier: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.PurchaseOrderInclude;

export const PO_DETAIL_INCLUDE = {
  ...PO_LIST_INCLUDE,
  createdBy: { select: { id: true, fullName: true } },
  lines: {
    orderBy: { lineNo: 'asc' },
    include: {
      product: { select: { id: true, sku: true, name: true } },
      unit: { select: { id: true, code: true, name: true } },
    },
  },
  receipts: {
    orderBy: { receivedAt: 'asc' },
    include: { warehouse: { select: { id: true, code: true, name: true } } },
  },
} satisfies Prisma.PurchaseOrderInclude;

export type PoListRow = Prisma.PurchaseOrderGetPayload<{ include: typeof PO_LIST_INCLUDE }>;
export type PoDetailRow = Prisma.PurchaseOrderGetPayload<{ include: typeof PO_DETAIL_INCLUDE }>;

export function toPoListItem(po: PoListRow): PoListItem {
  return {
    id: po.id,
    number: po.number,
    status: po.status as PoStatus,
    supplier: po.supplier,
    warehouse: po.warehouse,
    orderDate: formatDateOnly(po.orderDate),
    expectedDate: po.expectedDate ? formatDateOnly(po.expectedDate) : null,
    lineCount: po._count.lines,
    total: po.total.toFixed(2),
    createdAt: po.createdAt.toISOString(),
  };
}

/** True when anything was received on the PO (receipt documents or received quantities). */
export function receivedAnything(po: Pick<PoDetailRow, 'receipts' | 'lines'>): boolean {
  return po.receipts.length > 0 || po.lines.some((l) => l.receivedQty.gt(0));
}

export function toPoDetail(po: PoDetailRow): PoDetail {
  // Line subtotal / tax are not stored; recompute them with the same helper as at save time.
  const totals = computeTotals(
    po.lines.map((l) => ({
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      taxRate: l.taxRate,
    })),
  );
  return {
    ...toPoListItem(po),
    notes: po.notes,
    subtotal: po.subtotal.toFixed(2),
    discountTotal: po.discountTotal.toFixed(2),
    taxTotal: po.taxTotal.toFixed(2),
    confirmedAt: po.confirmedAt?.toISOString() ?? null,
    createdBy: po.createdBy,
    updatedAt: po.updatedAt.toISOString(),
    lines: po.lines.map((l, i) => ({
      id: l.id,
      lineNo: l.lineNo,
      product: l.product,
      unit: l.unit,
      unitFactor: l.unitFactor.toString(),
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toString(),
      taxRate: l.taxRate.toString(),
      lineSubtotal: totals.lines[i].lineSubtotal.toFixed(2),
      lineTax: totals.lines[i].lineTax.toFixed(2),
      lineTotal: l.lineTotal.toFixed(2),
      receivedQty: l.receivedQty.toString(),
    })),
    receipts: po.receipts.map((r) => ({
      id: r.id,
      number: r.number,
      receivedAt: r.receivedAt.toISOString(),
      warehouse: r.warehouse,
    })),
    ...poAllowedActions(po.status as PoStatus, receivedAnything(po)),
  };
}

/** JSON snapshot for the audit log. */
export function poSnapshot(po: PoDetailRow): Prisma.InputJsonObject {
  return {
    number: po.number,
    status: po.status,
    supplierId: po.supplierId,
    warehouseId: po.warehouseId,
    orderDate: formatDateOnly(po.orderDate),
    expectedDate: po.expectedDate ? formatDateOnly(po.expectedDate) : null,
    notes: po.notes,
    subtotal: po.subtotal.toFixed(2),
    taxTotal: po.taxTotal.toFixed(2),
    total: po.total.toFixed(2),
    lines: po.lines.map((l) => ({
      productId: l.productId,
      sku: l.product.sku,
      unit: l.unit.code,
      unitFactor: l.unitFactor.toString(),
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toString(),
      discountPct: l.discountPct.toString(),
      taxRate: l.taxRate.toString(),
      lineTotal: l.lineTotal.toFixed(2),
    })),
  };
}
