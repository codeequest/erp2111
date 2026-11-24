/**
 * Pure stock arithmetic used by StockService.post (no database access, fully unit-tested).
 *
 *   weightedAverageCost(totalQty, currentCost, inQty, inCost)
 *     new cost = (totalQty x currentCost + inQty x inCost) / (totalQty + inQty), 4 decimals.
 *     When the stock before the entry is <= 0 (nothing to average with, or negative stock
 *     allowed) the new cost is the entry cost.
 *
 *   planStockPost(moves, state, allowNegative)
 *     Applies the moves in order to an in-memory state (balance per product x warehouse,
 *     average cost and total stock per product) and returns the rows to write.
 *     Throws StockPlanError when a sign is wrong or a warehouse balance would go below zero
 *     while negative stock is not allowed.
 */
import { Prisma, StockMoveType } from '@prisma/client';
import { D, Num, round4 } from '../../common/document-totals';

type Dec = Prisma.Decimal;
const ZERO = D(0);

/** Entries that carry their own cost and change the weighted average. */
const VALUED_ENTRIES = new Set<StockMoveType>(['RECEIPT', 'OPENING', 'CUSTOMER_RETURN']);
/** Types whose quantity must be > 0. */
const POSITIVE = new Set<StockMoveType>(['RECEIPT', 'OPENING', 'TRANSFER_IN', 'CUSTOMER_RETURN']);
/** Types whose quantity must be < 0. */
const NEGATIVE = new Set<StockMoveType>(['DELIVERY', 'TRANSFER_OUT']);

export class StockPlanError extends Error {
  constructor(
    message: string,
    readonly kind: 'sign' | 'insufficient' | 'cost',
  ) {
    super(message);
  }
}

export function weightedAverageCost(totalQty: Num, currentCost: Num, inQty: Num, inCost: Num): Dec {
  const total = D(totalQty);
  const qty = D(inQty);
  if (total.lte(0)) return round4(inCost);
  const newQty = total.plus(qty);
  if (newQty.lte(0)) return round4(inCost);
  return round4(total.times(currentCost).plus(qty.times(inCost)).div(newQty));
}

export interface PlanMove {
  productId: string;
  warehouseId: string;
  type: StockMoveType;
  quantity: Num;
  unitCost?: Num | null;
}

export interface PlanState {
  /** key `${productId}:${warehouseId}` -> quantity */
  balances: Map<string, Dec>;
  /** productId -> current weighted average cost */
  costs: Map<string, Dec>;
  /** productId -> stock across every warehouse */
  totals: Map<string, Dec>;
  /** productId -> SKU, for error messages */
  labels?: Map<string, string>;
  /** warehouseId -> code, for error messages */
  warehouseLabels?: Map<string, string>;
}

export interface PlannedMove {
  index: number;
  productId: string;
  warehouseId: string;
  type: StockMoveType;
  quantity: Dec;
  unitCost: Dec;
  balanceAfter: Dec;
  /** Average cost of the product right after this move */
  averageCostAfter: Dec;
}

export interface StockPlan {
  moves: PlannedMove[];
  /** Final balance per touched `${productId}:${warehouseId}` */
  balances: Map<string, Dec>;
  /** Final average cost of every product whose cost changed */
  costs: Map<string, Dec>;
}

export const balanceKey = (productId: string, warehouseId: string) => `${productId}:${warehouseId}`;

export function planStockPost(
  moves: PlanMove[],
  state: PlanState,
  allowNegative: boolean,
): StockPlan {
  const balances = new Map(state.balances);
  const costs = new Map(state.costs);
  const totals = new Map(state.totals);
  const touched = new Map<string, Dec>();
  const changedCosts = new Map<string, Dec>();
  const planned: PlannedMove[] = [];
  const sku = (id: string) => state.labels?.get(id) ?? id;
  const wh = (id: string) => state.warehouseLabels?.get(id) ?? id;

  moves.forEach((m, index) => {
    const qty = round4(m.quantity);
    if (qty.isZero()) {
      throw new StockPlanError(`Move ${index + 1} (${sku(m.productId)}): quantity is zero`, 'sign');
    }
    if (POSITIVE.has(m.type) && qty.lt(0)) {
      throw new StockPlanError(
        `Move ${index + 1} (${sku(m.productId)}): ${m.type} quantity must be positive`,
        'sign',
      );
    }
    if (NEGATIVE.has(m.type) && qty.gt(0)) {
      throw new StockPlanError(
        `Move ${index + 1} (${sku(m.productId)}): ${m.type} quantity must be negative`,
        'sign',
      );
    }

    const key = balanceKey(m.productId, m.warehouseId);
    const before = balances.get(key) ?? ZERO;
    const total = totals.get(m.productId) ?? ZERO;
    const cost = costs.get(m.productId) ?? ZERO;
    const after = before.plus(qty);

    if (qty.lt(0) && after.lt(0) && !allowNegative) {
      throw new StockPlanError(
        `Insufficient stock for ${sku(m.productId)} in warehouse ${wh(m.warehouseId)}: ` +
          `available ${before.toFixed()}, requested ${qty.neg().toFixed()}`,
        'insufficient',
      );
    }

    let unitCost = cost;
    let newCost = cost;
    const ownCost = m.unitCost !== undefined && m.unitCost !== null ? round4(m.unitCost) : null;
    if (ownCost && ownCost.lt(0)) {
      throw new StockPlanError(`Move ${index + 1} (${sku(m.productId)}): negative unit cost`, 'cost');
    }
    const valued =
      qty.gt(0) && (VALUED_ENTRIES.has(m.type) || (m.type === 'ADJUSTMENT' && ownCost !== null));
    if (valued) {
      unitCost = ownCost ?? cost;
      newCost = weightedAverageCost(total, cost, qty, unitCost);
    } else if (qty.gt(0) && m.type === 'TRANSFER_IN' && ownCost !== null) {
      // The IN side of a transfer keeps the cost of its OUT side; the average is unchanged.
      unitCost = ownCost;
    }

    balances.set(key, after);
    totals.set(m.productId, total.plus(qty));
    touched.set(key, after);
    if (!newCost.eq(cost)) {
      costs.set(m.productId, newCost);
      changedCosts.set(m.productId, newCost);
    }
    planned.push({
      index,
      productId: m.productId,
      warehouseId: m.warehouseId,
      type: m.type,
      quantity: qty,
      unitCost,
      balanceAfter: after,
      averageCostAfter: newCost,
    });
  });

  return { moves: planned, balances: touched, costs: changedCosts };
}
