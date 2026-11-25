import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionCode } from '@erp/shared';
import { RequestUser } from '../../common/types/request-user';
import { DeliveriesService } from './deliveries.service';
import { ReturnsService } from './returns.service';

const D = (v: string | number) => new Prisma.Decimal(v);
const user: RequestUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test',
  roles: [],
  permissions: new Set<PermissionCode>(['sales.order.read', 'sales.delivery.create', 'sales.return.create']),
};
const UNIT_CTN = { id: 'ctn', code: 'CTN', name: 'Carton' };
const UNIT_PCS = { id: 'pcs', code: 'PCS', name: 'Piece' };

/**
 * Order SO-1 (warehouse w-1): line l-1 = 2 CTN of 24 PCS at 60.00, tax 19 %;
 * line l-2 = 5 PCS at 3.00, tax 19 %.
 */
function makeOrder(status = 'CONFIRMED', delivered: [number, number] = [0, 0]) {
  return {
    id: 'so-1',
    number: 'SO-2026-00001',
    status,
    customerId: 'c-1',
    warehouseId: 'w-1',
    discountType: null,
    discountValue: D(0),
    subtotal: D(135),
    customer: { id: 'c-1', isActive: true },
    lines: [
      {
        id: 'l-1',
        lineNo: 1,
        productId: 'p-1',
        unitFactor: D(24),
        quantity: D(2),
        deliveredQty: D(delivered[0]),
        unitPrice: D(60),
        discountPct: D(0),
        taxRate: D(19),
        product: { id: 'p-1', name: 'Water', averageCost: D(2), purchasePrice: D(1) },
      },
      {
        id: 'l-2',
        lineNo: 2,
        productId: 'p-2',
        unitFactor: D(1),
        quantity: D(5),
        deliveredQty: D(delivered[1]),
        unitPrice: D(3),
        discountPct: D(0),
        taxRate: D(19),
        product: { id: 'p-2', name: 'Soap', averageCost: D('1.5'), purchasePrice: D(1) },
      },
    ],
  };
}

function harness(order: ReturnType<typeof makeOrder>, opts: { deliveryLines?: any[]; invoiceLines?: any[]; invoice?: any } = {}) {
  const writes: Record<string, any[]> = { lineUpdates: [], orderUpdates: [], audit: [], deliveryLines: [], returnLines: [] };
  const tx: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    salesOrder: {
      findUnique: jest.fn().mockResolvedValue(order),
      update: jest.fn(async (a: any) => writes.orderUpdates.push(a.data)),
    },
    salesOrderLine: { update: jest.fn(async (a: any) => writes.lineUpdates.push({ id: a.where.id, ...a.data })) },
    delivery: {
      create: jest.fn(async (a: any) => ({ id: 'dn-1', ...a.data })),
      findUnique: jest.fn(async () => ({
        id: 'dn-1',
        number: 'DN-2026-00001',
        deliveredAt: new Date(),
        notes: null,
        createdAt: new Date(),
        createdBy: { id: user.id, fullName: 'Test' },
        warehouse: { id: 'w-1', code: 'MAIN', name: 'Main' },
        salesOrder: {
          id: 'so-1',
          number: order.number,
          status: writes.orderUpdates.at(-1)?.status ?? order.status,
          customer: { id: 'c-1', code: 'C1', name: 'Customer', address: null, phone: null, email: null, taxId: null },
        },
        lines: writes.deliveryLines.map((l: any, i: number) => {
          const ol = order.lines.find((x) => x.id === l.salesOrderLineId)!;
          return {
            id: `dl-${i}`,
            ...l,
            quantity: D(l.quantity),
            unitCost: D(l.unitCost),
            product: { id: ol.productId, sku: ol.productId.toUpperCase(), name: ol.product.name, baseUnit: UNIT_PCS },
            salesOrderLine: { lineNo: ol.lineNo, unitFactor: ol.unitFactor, unit: ol.id === 'l-1' ? UNIT_CTN : UNIT_PCS },
          };
        }),
      })),
    },
    deliveryLine: {
      createMany: jest.fn(async (a: any) => writes.deliveryLines.push(...a.data)),
      findMany: jest.fn().mockResolvedValue(opts.deliveryLines ?? []),
    },
    customerReturn: {
      create: jest.fn(async (a: any) => ({ id: 'ret-1', ...a.data })),
      findUnique: jest.fn(async () => ({
        id: 'ret-1',
        number: 'RET-2026-00001',
        returnedAt: new Date(),
        reason: 'Damaged',
        createdAt: new Date(),
        createdBy: { id: user.id, fullName: 'Test' },
        salesOrder: { id: 'so-1', number: order.number, status: order.status },
        customer: { id: 'c-1', code: 'C1', name: 'Customer' },
        warehouse: { id: 'w-1', code: 'MAIN', name: 'Main' },
        creditNote: null,
        lines: writes.returnLines.map((l: any, i: number) => {
          const ol = order.lines.find((x) => x.id === l.salesOrderLineId)!;
          return {
            id: `rl-${i}`,
            ...l,
            product: { id: ol.productId, sku: ol.productId.toUpperCase(), name: ol.product.name, baseUnit: UNIT_PCS },
            salesOrderLine: { lineNo: ol.lineNo, unitFactor: ol.unitFactor, unit: ol.id === 'l-1' ? UNIT_CTN : UNIT_PCS },
          };
        }),
      })),
    },
    customerReturnLine: {
      createMany: jest.fn(async (a: any) => writes.returnLines.push(...a.data)),
      findMany: jest.fn().mockResolvedValue([]),
    },
    invoiceLine: { findMany: jest.fn().mockResolvedValue(opts.invoiceLines ?? []) },
    invoice: {
      findFirst: jest.fn().mockResolvedValue(opts.invoice ?? null),
      aggregate: jest.fn().mockResolvedValue({ _sum: { total: null } }),
    },
  };
  const prisma: any = { $transaction: jest.fn((fn: any) => fn(tx)) };
  const audit: any = { log: jest.fn(async (...a: any[]) => writes.audit.push(a)) };
  const sequences: any = { next: jest.fn(async (type: string) => (type === 'DELIVERY' ? 'DN-2026-00001' : 'RET-2026-00001')) };
  const stock: any = {
    post: jest.fn(async (moves: any[]) =>
      moves.map((m) => ({ ...m, quantity: D(m.quantity), unitCost: m.type === 'DELIVERY' ? D('2.5') : D(m.unitCost) })),
    ),
  };
  const invoices: any = {
    createCreditNote: jest.fn(async () => ({ id: 'cn-1', number: 'CN-2026-00001', total: '57.12' })),
  };
  return {
    tx,
    writes,
    stock,
    invoices,
    audit,
    deliveries: new DeliveriesService(prisma, audit, sequences, {} as any, stock),
    returns: new ReturnsService(prisma, audit, sequences, stock, invoices),
  };
}

describe('DeliveriesService.create', () => {
  it('a partial delivery posts a stock OUT in base units and sets PARTIALLY_DELIVERED', async () => {
    const h = harness(makeOrder());
    const dn = await h.deliveries.create(
      { salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'l-1', quantity: '1' }, { salesOrderLineId: 'l-2', quantity: '0' }] },
      user,
    );
    const moves = h.stock.post.mock.calls[0][0];
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ productId: 'p-1', warehouseId: 'w-1', type: 'DELIVERY', sourceType: 'Delivery' });
    expect(moves[0].quantity.toString()).toBe('-24');
    expect(h.writes.deliveryLines[0].unitCost.toString()).toBe('2.5');
    expect(h.writes.lineUpdates).toEqual([{ id: 'l-1', deliveredQty: { increment: D(1) } }]);
    expect(h.writes.orderUpdates).toEqual([{ status: 'PARTIALLY_DELIVERED' }]);
    expect(h.audit.log).toHaveBeenCalledWith(user, 'Delivery', 'create', null, expect.anything(), expect.anything());
    expect(dn.number).toBe('DN-2026-00001');
    expect(dn.lines[0].baseQuantity).toBe('24');
    expect(dn.lines[0].unitCost).toBeUndefined(); // no inventory.cost.view
  });

  it('delivering the rest sets DELIVERED', async () => {
    const h = harness(makeOrder('PARTIALLY_DELIVERED', [1, 0]));
    await h.deliveries.create(
      { salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'l-1', quantity: '1' }, { salesOrderLineId: 'l-2', quantity: '5' }] },
      user,
    );
    expect(h.writes.orderUpdates).toEqual([{ status: 'DELIVERED' }]);
  });

  it('refuses an over-delivery (422) without touching stock', async () => {
    const h = harness(makeOrder('PARTIALLY_DELIVERED', [1, 0]));
    await expect(
      h.deliveries.create({ salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'l-1', quantity: '1.5' }] }, user),
    ).rejects.toMatchObject({ status: 422, response: { code: 'QUANTITY_EXCEEDS_REMAINING' } });
    expect(h.stock.post).not.toHaveBeenCalled();
  });

  it('refuses a delivery on a delivered or quotation order (409)', async () => {
    for (const status of ['DELIVERED', 'QUOTATION', 'CANCELLED']) {
      const h = harness(makeOrder(status));
      await expect(
        h.deliveries.create({ salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'l-1', quantity: '1' }] }, user),
      ).rejects.toMatchObject({ status: 409, response: { code: 'ORDER_NOT_DELIVERABLE' } });
    }
  });

  it('propagates the negative stock refusal of StockService and updates nothing', async () => {
    const h = harness(makeOrder());
    h.stock.post.mockRejectedValueOnce(new UnprocessableEntityException('Not enough stock of P-1 in MAIN'));
    await expect(
      h.deliveries.create({ salesOrderId: 'so-1', lines: [{ salesOrderLineId: 'l-1', quantity: '2' }] }, user),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(h.writes.deliveryLines).toEqual([]);
    expect(h.writes.lineUpdates).toEqual([]);
    expect(h.writes.orderUpdates).toEqual([]);
  });
});

describe('ReturnsService.create', () => {
  /** l-1 fully delivered (2 CTN at cost 2.25 / PCS), l-2 not delivered. */
  const deliveryLines = [{ salesOrderLineId: 'l-1', quantity: D(2), unitCost: D('2.25') }];

  it('posts a stock IN at the delivery cost, lowers deliveredQty and credits the invoiced goods', async () => {
    const h = harness(makeOrder('PARTIALLY_DELIVERED', [2, 0]), {
      deliveryLines,
      invoiceLines: [{ salesOrderLineId: 'l-1', quantity: D(2), unitFactor: D(24), invoice: { type: 'CUSTOMER_INVOICE' } }],
      invoice: { id: 'inv-1', total: D('142.80') },
    });
    const ret = await h.returns.create(
      { salesOrderId: 'so-1', reason: 'Damaged', lines: [{ salesOrderLineId: 'l-1', quantity: '0.5' }] },
      user,
    );
    const move = h.stock.post.mock.calls[0][0][0];
    expect(move).toMatchObject({ productId: 'p-1', type: 'CUSTOMER_RETURN', sourceType: 'CustomerReturn' });
    expect(move.quantity.toString()).toBe('12');
    expect(move.unitCost.toString()).toBe('2.25');

    expect(h.writes.returnLines[0].quantity.toString()).toBe('12'); // base units
    expect(h.writes.returnLines[0].unitPrice.toString()).toBe('2.5'); // 60 / 24
    expect(h.writes.returnLines[0].taxRate.toString()).toBe('19');
    expect(h.writes.lineUpdates).toEqual([{ id: 'l-1', deliveredQty: D('1.5') }]);
    expect(h.writes.orderUpdates).toEqual([]); // still PARTIALLY_DELIVERED

    expect(h.invoices.createCreditNote).toHaveBeenCalledTimes(1);
    const [src, , tx] = h.invoices.createCreditNote.mock.calls[0];
    expect(tx).toBe(h.tx);
    expect(src).toMatchObject({ invoiceId: 'inv-1', customerReturnId: 'ret-1', post: true });
    expect(src.lines).toHaveLength(1);
    expect(src.lines[0]).toMatchObject({ salesOrderLineId: 'l-1', productId: 'p-1' });
    expect(src.lines[0].quantity.toString()).toBe('0.5');
    expect(src.lines[0].unitFactor.toString()).toBe('24');
    expect(ret.total).toBe('35.70'); // 12 x 2.5 = 30.00 + 19 %
  });

  it('makes no credit note when nothing was invoiced', async () => {
    const h = harness(makeOrder('DELIVERED', [2, 5]), { deliveryLines });
    await h.returns.create(
      { salesOrderId: 'so-1', reason: 'Wrong item', lines: [{ salesOrderLineId: 'l-1', quantity: '2' }] },
      user,
    );
    expect(h.invoices.createCreditNote).not.toHaveBeenCalled();
    expect(h.writes.orderUpdates).toEqual([{ status: 'PARTIALLY_DELIVERED' }]);
    expect(h.stock.post.mock.calls[0][0][0].quantity.toString()).toBe('48');
  });

  it('refuses returning more than delivered minus returned (422)', async () => {
    const h = harness(makeOrder('PARTIALLY_DELIVERED', [2, 0]), { deliveryLines });
    h.tx.customerReturnLine.findMany.mockResolvedValue([{ salesOrderLineId: 'l-1', quantity: D(36) }]); // 1.5 CTN back
    await expect(
      h.returns.create({ salesOrderId: 'so-1', reason: 'x', lines: [{ salesOrderLineId: 'l-1', quantity: '1' }] }, user),
    ).rejects.toMatchObject({ status: 422, response: { code: 'QUANTITY_EXCEEDS_RETURNABLE' } });
    await expect(
      h.returns.create({ salesOrderId: 'so-1', reason: 'x', lines: [{ salesOrderLineId: 'l-2', quantity: '1' }] }, user),
    ).rejects.toMatchObject({ status: 422 });
    expect(h.stock.post).not.toHaveBeenCalled();
  });

  it('falls back to a customer credit note (discounts folded in) when the invoice has too little left', async () => {
    const order = makeOrder('DELIVERED', [2, 5]);
    Object.assign(order, { discountType: 'PERCENT', discountValue: D(10) });
    const h = harness(order, {
      deliveryLines,
      invoiceLines: [{ salesOrderLineId: 'l-1', quantity: D(2), unitFactor: D(24), invoice: { type: 'CUSTOMER_INVOICE' } }],
      invoice: { id: 'inv-1', total: D('10.00') },
    });
    await h.returns.create(
      { salesOrderId: 'so-1', reason: 'x', lines: [{ salesOrderLineId: 'l-1', quantity: '1' }] },
      user,
    );
    const [src] = h.invoices.createCreditNote.mock.calls[0];
    expect(src.invoiceId).toBeUndefined();
    expect(src.customerId).toBe('c-1');
    expect(src.lines[0].unitPrice.toString()).toBe('54'); // 60 less 10 % document discount
    expect(src.lines[0].discountPct.toString()).toBe('0');
  });
});
