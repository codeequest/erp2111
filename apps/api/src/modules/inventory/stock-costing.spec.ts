import { Prisma } from '@prisma/client';
import { D } from '../../common/document-totals';
import {
  balanceKey,
  PlanState,
  planStockPost,
  StockPlanError,
  weightedAverageCost,
} from './stock-costing';

const P = 'p1';
const A = 'wA';
const B = 'wB';

function state(
  balances: Record<string, number> = {},
  cost = 0,
  product = P,
): PlanState {
  const map = new Map<string, Prisma.Decimal>();
  let total = D(0);
  for (const [wh, q] of Object.entries(balances)) {
    map.set(balanceKey(product, wh), D(q));
    total = total.plus(q);
  }
  return {
    balances: map,
    costs: new Map([[product, D(cost)]]),
    totals: new Map([[product, total]]),
    labels: new Map([[product, 'SKU-1']]),
    warehouseLabels: new Map([
      [A, 'MAIN'],
      [B, 'SHOP'],
    ]),
  };
}

describe('weightedAverageCost', () => {
  it('averages the current stock and the entry', () => {
    // 10 @ 5 + 30 @ 9 = 50 + 270 = 320 / 40 = 8
    expect(weightedAverageCost(10, 5, 30, 9).toFixed(4)).toBe('8.0000');
  });

  it('rounds to 4 decimals', () => {
    // (3 x 1 + 1 x 2) / 4... use 3 @ 1 + 4 @ 2 = 11 / 7 = 1.571428...
    expect(weightedAverageCost(3, 1, 4, 2).toFixed(4)).toBe('1.5714');
  });

  it('takes the entry cost when the stock is empty', () => {
    expect(weightedAverageCost(0, 7, 5, 12).toFixed(4)).toBe('12.0000');
  });

  it('takes the entry cost when the stock is negative', () => {
    expect(weightedAverageCost(-4, 7, 10, 3).toFixed(4)).toBe('3.0000');
  });
});

describe('planStockPost', () => {
  it('recomputes the average on a receipt using the stock of every warehouse', () => {
    // 10 in A + 10 in B at 4; receive 20 at 7 into A -> (20 x 4 + 20 x 7) / 40 = 5.5
    const plan = planStockPost(
      [{ productId: P, warehouseId: A, type: 'RECEIPT', quantity: 20, unitCost: 7 }],
      state({ [A]: 10, [B]: 10 }, 4),
      false,
    );
    expect(plan.moves[0].unitCost.toFixed(4)).toBe('7.0000');
    expect(plan.moves[0].balanceAfter.toFixed()).toBe('30');
    expect(plan.costs.get(P)?.toFixed(4)).toBe('5.5000');
    expect(plan.balances.get(balanceKey(P, A))?.toFixed()).toBe('30');
    expect(plan.balances.has(balanceKey(P, B))).toBe(false);
  });

  it('chains several entries in order', () => {
    // 0 -> OPENING 10 @ 2 (cost 2) -> RECEIPT 10 @ 4 (cost 3)
    const plan = planStockPost(
      [
        { productId: P, warehouseId: A, type: 'OPENING', quantity: 10, unitCost: 2 },
        { productId: P, warehouseId: A, type: 'RECEIPT', quantity: 10, unitCost: 4 },
      ],
      state({}, 0),
      false,
    );
    expect(plan.moves.map((m) => m.averageCostAfter.toFixed(2))).toEqual(['2.00', '3.00']);
    expect(plan.costs.get(P)?.toFixed(2)).toBe('3.00');
  });

  it('writes outs at the current average cost without changing it', () => {
    const plan = planStockPost(
      [{ productId: P, warehouseId: A, type: 'DELIVERY', quantity: -4, unitCost: 99 }],
      state({ [A]: 10 }, 6.25),
      false,
    );
    expect(plan.moves[0].unitCost.toFixed(2)).toBe('6.25');
    expect(plan.moves[0].balanceAfter.toFixed()).toBe('6');
    expect(plan.costs.size).toBe(0);
  });

  it('values a positive adjustment at the current cost (average unchanged)', () => {
    const plan = planStockPost(
      [{ productId: P, warehouseId: A, type: 'ADJUSTMENT', quantity: 5 }],
      state({ [A]: 10 }, 3),
      false,
    );
    expect(plan.moves[0].unitCost.toFixed(2)).toBe('3.00');
    expect(plan.costs.size).toBe(0);
  });

  it('keeps the average on a transfer (OUT then IN)', () => {
    const plan = planStockPost(
      [
        { productId: P, warehouseId: A, type: 'TRANSFER_OUT', quantity: -3 },
        { productId: P, warehouseId: B, type: 'TRANSFER_IN', quantity: 3 },
      ],
      state({ [A]: 5 }, 8),
      false,
    );
    expect(plan.moves.map((m) => m.unitCost.toFixed(2))).toEqual(['8.00', '8.00']);
    expect(plan.balances.get(balanceKey(P, A))?.toFixed()).toBe('2');
    expect(plan.balances.get(balanceKey(P, B))?.toFixed()).toBe('3');
    expect(plan.costs.size).toBe(0);
  });

  it('refuses an out below zero when negative stock is not allowed', () => {
    const run = () =>
      planStockPost(
        [{ productId: P, warehouseId: A, type: 'DELIVERY', quantity: -11 }],
        state({ [A]: 10 }, 1),
        false,
      );
    expect(run).toThrow(StockPlanError);
    expect(run).toThrow('Insufficient stock for SKU-1 in warehouse MAIN: available 10, requested 11');
  });

  it('checks the balance of the warehouse, not the total', () => {
    expect(() =>
      planStockPost(
        [{ productId: P, warehouseId: B, type: 'TRANSFER_OUT', quantity: -1 }],
        state({ [A]: 50 }, 1),
        false,
      ),
    ).toThrow(/Insufficient stock/);
  });

  it('refuses a negative adjustment below zero', () => {
    expect(() =>
      planStockPost(
        [{ productId: P, warehouseId: A, type: 'ADJUSTMENT', quantity: -2 }],
        state({ [A]: 1 }, 1),
        false,
      ),
    ).toThrow(/Insufficient stock/);
  });

  it('allows negative stock when the setting allows it, then costs the next entry at its cost', () => {
    const plan = planStockPost(
      [
        { productId: P, warehouseId: A, type: 'DELIVERY', quantity: -5 },
        { productId: P, warehouseId: A, type: 'RECEIPT', quantity: 10, unitCost: 4 },
      ],
      state({ [A]: 2 }, 6),
      true,
    );
    expect(plan.moves[0].balanceAfter.toFixed()).toBe('-3');
    expect(plan.moves[1].balanceAfter.toFixed()).toBe('7');
    expect(plan.costs.get(P)?.toFixed(2)).toBe('4.00');
  });

  it('rejects wrong signs and zero quantities', () => {
    const s = state({ [A]: 10 }, 1);
    expect(() =>
      planStockPost([{ productId: P, warehouseId: A, type: 'RECEIPT', quantity: -1 }], s, false),
    ).toThrow(/must be positive/);
    expect(() =>
      planStockPost([{ productId: P, warehouseId: A, type: 'DELIVERY', quantity: 1 }], s, false),
    ).toThrow(/must be negative/);
    expect(() =>
      planStockPost([{ productId: P, warehouseId: A, type: 'ADJUSTMENT', quantity: 0 }], s, false),
    ).toThrow(/zero/);
  });

  it('does not mutate the given state', () => {
    const s = state({ [A]: 10 }, 1);
    planStockPost([{ productId: P, warehouseId: A, type: 'RECEIPT', quantity: 5, unitCost: 3 }], s, false);
    expect(s.balances.get(balanceKey(P, A))?.toFixed()).toBe('10');
    expect(s.costs.get(P)?.toFixed()).toBe('1');
  });
});
