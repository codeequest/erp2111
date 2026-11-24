import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { balanceKey, planStockPost } from '../inventory/stock-costing';
import {
  baseUnitCost,
  planReceipt,
  ReceiptRuleError,
  ReceivablePoLine,
  threeWayHasVariance,
  threeWayLine,
} from './receipt-rules';
import { GoodsReceiptsService } from './goods-receipts.service';

const D = (v: string | number) => new Prisma.Decimal(v);

/** Line 1: 10 boxes of 12 at 24.00 -10 %; line 2: 5 pieces at 3.00. */
const lines: ReceivablePoLine[] = [
  {
    id: 'l1',
    lineNo: 1,
    productId: 'p1',
    productLabel: 'Water',
    quantity: '10',
    receivedQty: '0',
    unitFactor: '12',
    unitPrice: '24',
    discountPct: '10',
  },
  {
    id: 'l2',
    lineNo: 2,
    productId: 'p2',
    productLabel: 'Soap',
    quantity: '5',
    receivedQty: '0',
    unitFactor: '1',
    unitPrice: '3',
    discountPct: '0',
  },
];

describe('baseUnitCost', () => {
  it('is the PO price after discount divided by the unit factor, before tax', () => {
    expect(baseUnitCost('24', '10', '12').toString()).toBe('1.8');
    expect(baseUnitCost('10', '0', '3').toString()).toBe('3.3333');
  });
});

describe('planReceipt', () => {
  it('partial receipt -> PARTIALLY_RECEIVED, base quantities and costs', () => {
    const plan = planReceipt('CONFIRMED', lines, [{ purchaseOrderLineId: 'l1', quantity: '4' }]);
    expect(plan.status).toBe('PARTIALLY_RECEIVED');
    expect(plan.lines[0].baseQuantity.toString()).toBe('48');
    expect(plan.lines[0].unitCost.toString()).toBe('1.8');
    expect(plan.lines[0].newReceivedQty.toString()).toBe('4');
  });

  it('receiving the rest -> RECEIVED', () => {
    const after = lines.map((l) => (l.id === 'l1' ? { ...l, receivedQty: '4' } : l));
    const plan = planReceipt('PARTIALLY_RECEIVED', after, [
      { purchaseOrderLineId: 'l1', quantity: '6' },
      { purchaseOrderLineId: 'l2', quantity: '5' },
    ]);
    expect(plan.status).toBe('RECEIVED');
  });

  it('a line still open keeps the PO PARTIALLY_RECEIVED', () => {
    const plan = planReceipt('CONFIRMED', lines, [{ purchaseOrderLineId: 'l1', quantity: '10' }]);
    expect(plan.status).toBe('PARTIALLY_RECEIVED');
  });

  it('refuses over-receipt', () => {
    const after = lines.map((l) => (l.id === 'l1' ? { ...l, receivedQty: '8' } : l));
    expect(() => planReceipt('PARTIALLY_RECEIVED', after, [{ purchaseOrderLineId: 'l1', quantity: '2.5' }])).toThrow(
      /only 2 left to receive/,
    );
    try {
      planReceipt('PARTIALLY_RECEIVED', after, [{ purchaseOrderLineId: 'l1', quantity: '3' }]);
    } catch (e) {
      expect((e as ReceiptRuleError).kind).toBe('over');
    }
  });

  it('refuses draft, received and cancelled orders, zero quantities, duplicates and foreign lines', () => {
    for (const s of ['DRAFT', 'RECEIVED', 'CANCELLED'] as const) {
      expect(() => planReceipt(s, lines, [{ purchaseOrderLineId: 'l1', quantity: '1' }])).toThrow(ReceiptRuleError);
    }
    expect(() => planReceipt('CONFIRMED', lines, [{ purchaseOrderLineId: 'l1', quantity: '0' }])).toThrow(/greater than 0/);
    expect(() =>
      planReceipt('CONFIRMED', lines, [
        { purchaseOrderLineId: 'l1', quantity: '1' },
        { purchaseOrderLineId: 'l1', quantity: '1' },
      ]),
    ).toThrow(/more than once/);
    expect(() => planReceipt('CONFIRMED', lines, [{ purchaseOrderLineId: 'x', quantity: '1' }])).toThrow(/does not belong/);
    expect(() => planReceipt('CONFIRMED', lines, [])).toThrow(/at least one line/);
  });

  it('feeds the weighted average cost: 20 in stock at 2.10 + 48 received at 1.80 -> 1.8882', () => {
    const plan = planReceipt('CONFIRMED', lines, [{ purchaseOrderLineId: 'l1', quantity: '4' }]);
    const stock = planStockPost(
      plan.lines.map((l) => ({
        productId: l.productId,
        warehouseId: 'w1',
        type: 'RECEIPT' as const,
        quantity: l.baseQuantity,
        unitCost: l.unitCost,
      })),
      {
        balances: new Map([[balanceKey('p1', 'w1'), D(20)]]),
        costs: new Map([['p1', D('2.1')]]),
        totals: new Map([['p1', D(20)]]),
      },
      false,
    );
    // (20 x 2.10 + 48 x 1.80) / 68 = 128.4 / 68 = 1.88823...
    expect(stock.moves[0].averageCostAfter.toString()).toBe('1.8882');
    expect(stock.moves[0].balanceAfter.toString()).toBe('68');
  });
});

describe('threeWayLine', () => {
  const base = { orderedQty: '10', unitPrice: '24', discountPct: '10' };

  it('MATCHED when ordered = received = billed at the PO price', () => {
    const r = threeWayLine({ ...base, receivedQty: '10', billed: [{ quantity: '10', lineSubtotal: '216' }] });
    expect(r.status).toBe('MATCHED');
    expect(r.orderedAmount.toFixed(2)).toBe('216.00');
    expect(r.priceVariance.toFixed(2)).toBe('0.00');
  });

  it('TO_RECEIVE / TO_BILL while in progress', () => {
    expect(threeWayLine({ ...base, receivedQty: '4', billed: [] }).status).toBe('TO_RECEIVE');
    expect(threeWayLine({ ...base, receivedQty: '10', billed: [{ quantity: '4', lineSubtotal: '86.4' }] }).status).toBe(
      'TO_BILL',
    );
  });

  it('OVER_BILLED when more is billed than received, with the quantity variance', () => {
    const r = threeWayLine({
      ...base,
      receivedQty: '4',
      billed: [
        { quantity: '3', lineSubtotal: '64.8' },
        { quantity: '3', lineSubtotal: '64.8' },
      ],
    });
    expect(r.status).toBe('OVER_BILLED');
    expect(r.billedQty.toString()).toBe('6');
    expect(r.qtyVariance.toString()).toBe('2');
    expect(r.receivedAmount.toFixed(2)).toBe('86.40');
    expect(r.billedAmount.toFixed(2)).toBe('129.60');
  });

  it('PRICE_VARIANCE when the billed price differs from the PO net price', () => {
    const r = threeWayLine({ ...base, receivedQty: '10', billed: [{ quantity: '10', lineSubtotal: '230' }] });
    expect(r.status).toBe('PRICE_VARIANCE');
    expect(r.priceVariance.toFixed(2)).toBe('14.00');
    expect(threeWayHasVariance([r.status, 'MATCHED'])).toBe(true);
    expect(threeWayHasVariance(['TO_BILL', 'MATCHED'])).toBe(false);
  });

  it('counts draft quantities apart', () => {
    const r = threeWayLine({ ...base, receivedQty: '10', billed: [], draftQty: '10' });
    expect(r.draftBilledQty.toString()).toBe('10');
    expect(r.status).toBe('TO_BILL');
  });
});

describe('GoodsReceiptsService.create', () => {
  function setup(po: { status: string; receivedQty: string }) {
    const calls: Record<string, any[]> = { lineUpdates: [], poUpdates: [], audits: [] };
    const tx: any = {
      $queryRaw: jest.fn(async () => []),
      purchaseOrder: {
        findUnique: async () => ({
          id: 'po1',
          number: 'PO-2026-00001',
          status: po.status,
          warehouseId: 'w1',
          lines: [
            {
              id: 'l1',
              lineNo: 1,
              productId: 'p1',
              product: { sku: 'W', name: 'Water' },
              quantity: D(10),
              receivedQty: D(po.receivedQty),
              unitFactor: D(12),
              unitPrice: D(24),
              discountPct: D(10),
            },
          ],
        }),
        update: async (a: any) => calls.poUpdates.push(a.data),
      },
      goodsReceipt: { create: jest.fn(async () => ({ id: 'gr1' })) },
      purchaseOrderLine: { update: async (a: any) => calls.lineUpdates.push(a.data) },
    };
    const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    const audit: any = { log: jest.fn(async (...a: any[]) => calls.audits.push(a)) };
    const sequences: any = { next: jest.fn(async () => 'GR-2026-00001') };
    const stock: any = { post: jest.fn(async () => []) };
    const service = new GoodsReceiptsService(prisma, audit, sequences, stock);
    jest.spyOn(service, 'get').mockResolvedValue({ id: 'gr1' } as any);
    return { service, tx, stock, calls, sequences };
  }
  const user: any = { id: 'u1' };

  it('posts the stock IN in the same transaction and updates the PO', async () => {
    const { service, tx, stock, calls, sequences } = setup({ status: 'CONFIRMED', receivedQty: '0' });
    await service.create({ purchaseOrderId: 'po1', lines: [{ purchaseOrderLineId: 'l1', quantity: '4' }] } as any, user);
    expect(sequences.next).toHaveBeenCalledWith('GOODS_RECEIPT', tx, expect.any(Date));
    const [moves, , passedTx] = stock.post.mock.calls[0];
    expect(passedTx).toBe(tx);
    expect(moves[0]).toMatchObject({ type: 'RECEIPT', productId: 'p1', warehouseId: 'w1', reference: 'GR-2026-00001' });
    expect(moves[0].quantity.toString()).toBe('48');
    expect(moves[0].unitCost.toString()).toBe('1.8');
    expect(calls.lineUpdates[0].receivedQty.toString()).toBe('4');
    expect(calls.poUpdates[0].status).toBe('PARTIALLY_RECEIVED');
    expect(calls.audits.map((a) => a[1])).toEqual(['GoodsReceipt', 'PurchaseOrder']);
  });

  it('422 on over-receipt, 409 on a draft PO, nothing written', async () => {
    const a = setup({ status: 'PARTIALLY_RECEIVED', receivedQty: '8' });
    await expect(
      a.service.create({ purchaseOrderId: 'po1', lines: [{ purchaseOrderLineId: 'l1', quantity: '3' }] } as any, user),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(a.stock.post).not.toHaveBeenCalled();
    expect(a.tx.goodsReceipt.create).not.toHaveBeenCalled();

    const b = setup({ status: 'DRAFT', receivedQty: '0' });
    await expect(
      b.service.create({ purchaseOrderId: 'po1', lines: [{ purchaseOrderLineId: 'l1', quantity: '1' }] } as any, user),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
