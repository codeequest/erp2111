import { Prisma } from '@prisma/client';

/**
 * Line and document totals, computed server-side for every business document
 * (purchase orders, quotations / sales orders, invoices, credit notes).
 *
 * Rules
 *  - line subtotal = qty x unit price x (1 - discount %), rounded to 2 decimals
 *  - the document discount (percent or amount) is spread over the lines
 *    proportionally before tax, so tax is computed on the discounted base
 *  - line tax = discounted base x tax %, rounded to 2 decimals per line
 *  - total = sum(discounted bases) + sum(line taxes)
 */
export type Num = Prisma.Decimal | string | number;
export const D = (v: Num) => new Prisma.Decimal(v);
const ZERO = new Prisma.Decimal(0);

export function round2(v: Num): Prisma.Decimal {
  return D(v).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function round4(v: Num): Prisma.Decimal {
  return D(v).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface LineInput {
  quantity: Num;
  unitPrice: Num;
  /** 0–100 */
  discountPct?: Num;
  /** 0–100 */
  taxRate?: Num;
}

export interface LineResult {
  /** qty x price after the line discount */
  lineSubtotal: Prisma.Decimal;
  /** Share of the document discount taken by this line */
  docDiscount: Prisma.Decimal;
  lineTax: Prisma.Decimal;
  /** lineSubtotal - docDiscount + lineTax */
  lineTotal: Prisma.Decimal;
}

export interface DocumentTotals {
  lines: LineResult[];
  /** Sum of qty x price before any discount */
  gross: Prisma.Decimal;
  /** Sum of line subtotals (after line discounts) */
  subtotal: Prisma.Decimal;
  /** Line discounts + document discount */
  discountTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  total: Prisma.Decimal;
}

export interface DocumentDiscount {
  type: 'PERCENT' | 'AMOUNT';
  value: Num;
}

export function computeLine(line: LineInput): Prisma.Decimal {
  const gross = D(line.quantity).mul(D(line.unitPrice));
  const pct = D(line.discountPct ?? 0);
  return round2(gross.mul(D(100).sub(pct)).div(100));
}

export function computeTotals(
  inputs: LineInput[],
  discount?: DocumentDiscount | null,
): DocumentTotals {
  const gross = round2(
    inputs.reduce((sum, l) => sum.add(D(l.quantity).mul(D(l.unitPrice))), ZERO),
  );
  const subs = inputs.map(computeLine);
  const subtotal = subs.reduce((a, b) => a.add(b), ZERO);

  let docDiscount = ZERO;
  if (discount && D(discount.value).gt(0) && subtotal.gt(0)) {
    docDiscount =
      discount.type === 'PERCENT'
        ? round2(subtotal.mul(D(discount.value)).div(100))
        : round2(Prisma.Decimal.min(D(discount.value), subtotal));
  }

  // Spread the document discount; the last non-zero line takes the rounding rest.
  const shares = subs.map(() => ZERO);
  if (docDiscount.gt(0)) {
    let left = docDiscount;
    const lastIdx = subs.reduce((last, s, i) => (s.gt(0) ? i : last), -1);
    subs.forEach((s, i) => {
      if (i === lastIdx) {
        shares[i] = left;
      } else if (s.gt(0)) {
        shares[i] = round2(docDiscount.mul(s).div(subtotal));
        left = left.sub(shares[i]);
      }
    });
  }

  const lines = inputs.map((l, i) => {
    const base = subs[i].sub(shares[i]);
    const lineTax = round2(base.mul(D(l.taxRate ?? 0)).div(100));
    return {
      lineSubtotal: subs[i],
      docDiscount: shares[i],
      lineTax,
      lineTotal: base.add(lineTax),
    };
  });

  const taxTotal = lines.reduce((a, l) => a.add(l.lineTax), ZERO);
  const total = subtotal.sub(docDiscount).add(taxTotal);
  return {
    lines,
    gross,
    subtotal,
    discountTotal: gross.sub(subtotal).add(docDiscount),
    taxTotal,
    total,
  };
}
