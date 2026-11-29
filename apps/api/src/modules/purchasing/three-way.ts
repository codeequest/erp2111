import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PoStatus, ThreeWayMatch } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { threeWayHasVariance, threeWayLine } from './receipt-rules';

type Db = Prisma.TransactionClient | PrismaService;

/** Bill statuses counted as "billed" (DRAFT is shown apart, CANCELLED ignored). */
export const BILLED_STATUSES = ['POSTED', 'PARTIALLY_PAID', 'PAID'] as const;

/**
 * Three-way match of a purchase order: ordered (PO line), received (receipt lines)
 * and billed (supplier bill lines linked to the PO line).
 */
export async function loadThreeWay(db: Db, purchaseOrderId: string): Promise<ThreeWayMatch> {
  const po = await db.purchaseOrder.findUnique({
    where: { id: purchaseOrderId },
    include: {
      supplier: { select: { id: true, code: true, name: true } },
      lines: {
        orderBy: { lineNo: 'asc' },
        include: {
          product: { select: { id: true, sku: true, name: true } },
          unit: { select: { id: true, code: true, name: true } },
          receiptLines: { select: { quantity: true } },
          invoiceLines: {
            where: { invoice: { type: 'SUPPLIER_BILL', status: { not: 'CANCELLED' } } },
            select: { quantity: true, lineSubtotal: true, invoice: { select: { status: true } } },
          },
        },
      },
    },
  });
  if (!po) throw new NotFoundException('Purchase order not found');

  const ZERO = new Prisma.Decimal(0);
  let ordered = ZERO;
  let received = ZERO;
  let billed = ZERO;
  let variance = ZERO;

  const lines = po.lines.map((l) => {
    const posted = l.invoiceLines.filter((b) =>
      (BILLED_STATUSES as readonly string[]).includes(b.invoice.status),
    );
    const draftQty = l.invoiceLines
      .filter((b) => b.invoice.status === 'DRAFT')
      .reduce((s, b) => s.add(b.quantity), ZERO);
    // Receipt lines are the source of truth for "received"; receivedQty is their running sum.
    const receivedQty = l.receiptLines.reduce((s, r) => s.add(r.quantity), ZERO);
    const c = threeWayLine({
      orderedQty: l.quantity,
      receivedQty,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      billed: posted,
      draftQty,
    });
    ordered = ordered.add(c.orderedAmount);
    received = received.add(c.receivedAmount);
    billed = billed.add(c.billedAmount);
    variance = variance.add(c.priceVariance);
    return {
      purchaseOrderLineId: l.id,
      lineNo: l.lineNo,
      product: l.product,
      unit: l.unit,
      orderedQty: c.orderedQty.toString(),
      receivedQty: c.receivedQty.toString(),
      billedQty: c.billedQty.toString(),
      draftBilledQty: c.draftBilledQty.toString(),
      poNetPrice: c.poNetPrice.toString(),
      orderedAmount: c.orderedAmount.toFixed(2),
      receivedAmount: c.receivedAmount.toFixed(2),
      billedAmount: c.billedAmount.toFixed(2),
      qtyVariance: c.qtyVariance.toString(),
      priceVariance: c.priceVariance.toFixed(2),
      status: c.status,
    };
  });

  return {
    purchaseOrder: {
      id: po.id,
      number: po.number,
      status: po.status as PoStatus,
      supplier: po.supplier,
    },
    lines,
    totals: {
      orderedAmount: ordered.toFixed(2),
      receivedAmount: received.toFixed(2),
      billedAmount: billed.toFixed(2),
      priceVariance: variance.toFixed(2),
    },
    hasVariance: threeWayHasVariance(lines.map((l) => l.status)),
  };
}
