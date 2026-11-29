import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { StockService } from './stock.service';

const user = { id: 'u1' };
const P1 = '00000000-0000-0000-0000-0000000000a1';
const W1 = '00000000-0000-0000-0000-0000000000b1';

/** Minimal transaction client: one product, one warehouse, an in-memory balance. */
function fakeTx(opts: { qty: number; cost: number; allowNegative?: boolean }) {
  const written = { moves: [] as any[], balances: [] as any[], products: [] as any[] };
  let balance = new Prisma.Decimal(opts.qty);
  const tx: any = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('FROM products'))
        return [{ id: P1, sku: 'SKU-1', average_cost: new Prisma.Decimal(opts.cost) }];
      if (sql.includes('FROM stock_balances'))
        return [{ product_id: P1, warehouse_id: W1, quantity: balance }];
      throw new Error(`unexpected SQL ${sql}`);
    }),
    warehouse: { findMany: async () => [{ id: W1, code: 'MAIN', isActive: true }] },
    stockBalance: {
      createMany: async () => ({ count: 0 }),
      groupBy: async () => [{ productId: P1, _sum: { quantity: balance } }],
      update: async ({ data }: any) => {
        written.balances.push(data);
        balance = data.quantity;
      },
    },
    companySettings: {
      findUnique: async () => ({ allowNegativeStock: opts.allowNegative ?? false }),
    },
    stockMove: {
      aggregate: async () => ({ _max: { createdAt: null } }),
      createMany: async ({ data }: any) => {
        written.moves.push(...data);
        return { count: data.length };
      },
    },
    product: { update: async ({ data }: any) => written.products.push(data) },
  };
  return { tx, written };
}

describe('StockService.post', () => {
  it('writes the moves, the balance and the new average cost in the given transaction', async () => {
    const { tx, written } = fakeTx({ qty: 10, cost: 5 });
    const prisma = { $transaction: jest.fn() } as unknown as PrismaService;
    const service = new StockService(prisma);

    const res = await service.post(
      [{ productId: P1, warehouseId: W1, type: 'RECEIPT', quantity: '30', unitCost: '9', reference: 'GR-1' }],
      user,
      tx,
    );

    expect((prisma.$transaction as jest.Mock).mock.calls).toHaveLength(0);
    expect(res[0].balanceAfter.toFixed()).toBe('40');
    expect(res[0].averageCostAfter.toFixed(2)).toBe('8.00');
    expect(written.moves).toHaveLength(1);
    expect(written.moves[0]).toMatchObject({ type: 'RECEIPT', reference: 'GR-1', createdById: 'u1' });
    expect(written.balances[0].quantity.toFixed()).toBe('40');
    expect(written.products[0].averageCost.toFixed(2)).toBe('8.00');
  });

  it('opens its own transaction when none is given', async () => {
    const { tx } = fakeTx({ qty: 10, cost: 5 });
    const prisma = {
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    } as unknown as PrismaService;
    await new StockService(prisma).post(
      [{ productId: P1, warehouseId: W1, type: 'DELIVERY', quantity: -2 }],
      user,
    );
    expect((prisma.$transaction as jest.Mock).mock.calls).toHaveLength(1);
  });

  it('refuses negative stock with 422 and writes nothing', async () => {
    const { tx, written } = fakeTx({ qty: 1, cost: 5 });
    const service = new StockService({} as PrismaService);
    await expect(
      service.post([{ productId: P1, warehouseId: W1, type: 'DELIVERY', quantity: -3 }], user, tx),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(written.moves).toHaveLength(0);
    expect(written.balances).toHaveLength(0);
  });

  it('accepts negative stock when the company settings allow it', async () => {
    const { tx, written } = fakeTx({ qty: 1, cost: 5, allowNegative: true });
    const res = await new StockService({} as PrismaService).post(
      [{ productId: P1, warehouseId: W1, type: 'DELIVERY', quantity: -3 }],
      user,
      tx,
    );
    expect(res[0].balanceAfter.toFixed()).toBe('-2');
    expect(res[0].unitCost.toFixed(2)).toBe('5.00');
    expect(written.products).toHaveLength(0);
  });
});
