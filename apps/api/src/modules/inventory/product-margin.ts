import { Prisma } from '@prisma/client';

type Dec = Prisma.Decimal;

export interface MarginFigures {
  cost: Dec;
  profit: Dec;
  /** Margin on the sale price in %, 2 decimals; null when the sale price is 0 */
  marginPercent: Dec | null;
}

/** Cost used for margins: the weighted average cost once there is one, else the purchase price. */
export function costBasis(averageCost: Dec, purchasePrice: Dec): Dec {
  return averageCost.gt(0) ? averageCost : purchasePrice;
}

/** profit = sale - cost; margin % = profit / sale x 100 (half up, 2 decimals). */
export function computeMargin(salePrice: Dec, averageCost: Dec, purchasePrice: Dec): MarginFigures {
  const cost = costBasis(averageCost, purchasePrice);
  const profit = salePrice.sub(cost);
  const marginPercent = salePrice.isZero()
    ? null
    : profit.div(salePrice).mul(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return { cost, profit, marginPercent };
}

/**
 * Rounds to the nearest multiple of step, half up (step "0.05" -> 12.34 becomes 12.35).
 * Prices are never negative here, so half up is unambiguous.
 */
export function roundToStep(value: Dec, step: Dec): Dec {
  return value.div(step).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).mul(step);
}

/** New price after a % change, rounded to step. */
export function adjustPrice(price: Dec, percent: Dec, step: Dec): Dec {
  return roundToStep(price.mul(percent.div(100).add(1)), step);
}
