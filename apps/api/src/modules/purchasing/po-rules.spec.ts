import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PoStatus } from '@erp/shared';
import { computeTotals } from '../../common/document-totals';
import {
  buildSuggestionGroups,
  nextSupplierCode,
  poActionError,
  poAllowedActions,
  PoLineError,
  poNextStatus,
  PoPricingProduct,
  resolvePoLine,
  SuggestionCandidate,
  suggestedQuantity,
} from './po-rules';
import { balanceDue } from './suppliers.service';
import { PurchaseOrdersService } from './purchase-orders.service';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('purchase order status transitions', () => {
  const all: PoStatus[] = ['DRAFT', 'CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'];

  it('edits drafts only (confirmed documents are immutable)', () => {
    expect(all.filter((s) => poActionError(s, 'edit') === null)).toEqual(['DRAFT']);
  });

  it('confirms drafts only: DRAFT -> CONFIRMED', () => {
    expect(all.filter((s) => poActionError(s, 'confirm') === null)).toEqual(['DRAFT']);
    expect(poNextStatus('DRAFT', 'confirm')).toBe('CONFIRMED');
  });

  it('cancels DRAFT or CONFIRMED when nothing was received', () => {
    expect(all.filter((s) => poActionError(s, 'cancel', false) === null)).toEqual(['DRAFT', 'CONFIRMED']);
    expect(poNextStatus('CONFIRMED', 'cancel')).toBe('CANCELLED');
  });

  it('refuses to cancel once goods were received', () => {
    expect(poActionError('CONFIRMED', 'cancel', true)).toMatch(/already received/);
    expect(poActionError('PARTIALLY_RECEIVED', 'cancel', true)).not.toBeNull();
    expect(poActionError('RECEIVED', 'cancel', true)).not.toBeNull();
  });

  it('cannot confirm or cancel twice', () => {
    expect(poActionError('CONFIRMED', 'confirm')).not.toBeNull();
    expect(poActionError('CANCELLED', 'cancel')).not.toBeNull();
    expect(poActionError('CANCELLED', 'confirm')).not.toBeNull();
  });

  it('lists the allowed actions per status', () => {
    expect(poAllowedActions('DRAFT', false)).toEqual({ canEdit: true, canConfirm: true, canCancel: true });
    expect(poAllowedActions('CONFIRMED', false)).toEqual({ canEdit: false, canConfirm: false, canCancel: true });
    expect(poAllowedActions('CONFIRMED', true)).toEqual({ canEdit: false, canConfirm: false, canCancel: false });
    expect(poAllowedActions('RECEIVED', true)).toEqual({ canEdit: false, canConfirm: false, canCancel: false });
  });
});

describe('PurchaseOrdersService status changes', () => {
  const user = { id: 'u1', email: 'a@b', fullName: 'A', roles: [], permissions: new Set() } as never;

  function serviceFor(status: PoStatus, receivedQty = '0') {
    const po = {
      id: 'po1',
      number: 'PO-2026-00001',
      status,
      supplierId: 's1',
      lines: [{ receivedQty: D(receivedQty) }],
      receipts: [],
      total: D(10),
    };
    const update = jest.fn().mockResolvedValue({ ...po, status: 'CANCELLED' });
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      purchaseOrder: { findUnique: jest.fn().mockResolvedValue(po), update },
      supplier: { findUnique: jest.fn().mockResolvedValue({ isActive: true }) },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    const audit = { log: jest.fn() };
    const svc = new PurchaseOrdersService(prisma as never, audit as never, {} as never, {} as never);
    jest.spyOn(svc, 'get').mockResolvedValue({} as never);
    return { svc, update, audit };
  }

  it('confirms a draft, stamps confirmedAt and writes an audit row', async () => {
    const { svc, update, audit } = serviceFor('DRAFT');
    await svc.confirm('po1', user);
    expect(update.mock.calls[0][0].data.status).toBe('CONFIRMED');
    expect(update.mock.calls[0][0].data.confirmedAt).toBeInstanceOf(Date);
    expect(audit.log).toHaveBeenCalledWith(
      user,
      'PurchaseOrder',
      'confirm',
      { status: 'DRAFT' },
      expect.anything(),
      expect.objectContaining({ entityId: 'po1' }),
    );
  });

  it('answers 409 when confirming a confirmed order', async () => {
    const { svc, update } = serviceFor('CONFIRMED');
    await expect(svc.confirm('po1', user)).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('answers 409 when cancelling an order with received quantities', async () => {
    const { svc, update } = serviceFor('CONFIRMED', '2');
    await expect(svc.cancel('po1', user)).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('answers 409 when editing a confirmed order', async () => {
    const { svc } = serviceFor('CONFIRMED');
    await expect(svc.update('po1', { notes: 'x' }, user)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('resolvePoLine', () => {
  const product: PoPricingProduct = {
    id: 'p1',
    name: 'Olive oil',
    isActive: true,
    baseUnitId: 'PCS',
    purchasePrice: '7.5',
    taxRate: '19.00',
    purchaseUnits: [{ unitId: 'CTN', factor: '12' }],
  };

  it('defaults to the base unit, factor 1, purchase price and the product tax', () => {
    const l = resolvePoLine({ productId: 'p1', quantity: '3' }, product);
    expect(l.unitId).toBe('PCS');
    expect(l.unitFactor.toString()).toBe('1');
    expect(l.unitPrice.toString()).toBe('7.5');
    expect(l.taxRate.toString()).toBe('19');
    expect(l.discountPct.toString()).toBe('0');
  });

  it('copies the pack factor and multiplies the default price', () => {
    const l = resolvePoLine({ productId: 'p1', unitId: 'CTN', quantity: '2' }, product);
    expect(l.unitFactor.toString()).toBe('12');
    expect(l.unitPrice.toString()).toBe('90');
  });

  it('keeps an explicit price and discount', () => {
    const l = resolvePoLine(
      { productId: 'p1', quantity: '1', unitPrice: '6.25', discountPct: '10' },
      product,
    );
    expect(l.unitPrice.toString()).toBe('6.25');
    expect(l.discountPct.toString()).toBe('10');
  });

  it('uses 0 % tax when the product has no tax rate', () => {
    expect(resolvePoLine({ productId: 'p1', quantity: '1' }, { ...product, taxRate: null }).taxRate.toString()).toBe(
      '0',
    );
  });

  it('rejects inactive products, unknown products, foreign units and zero quantities', () => {
    expect(() => resolvePoLine({ productId: 'p1', quantity: '1' }, { ...product, isActive: false })).toThrow(
      PoLineError,
    );
    expect(() => resolvePoLine({ productId: 'p9', quantity: '1' }, undefined)).toThrow(/does not exist/);
    expect(() => resolvePoLine({ productId: 'p1', unitId: 'KG', quantity: '1' }, product)).toThrow(/unit/);
    expect(() => resolvePoLine({ productId: 'p1', quantity: '0' }, product)).toThrow(/greater than 0/);
  });
});

describe('purchase order totals (server-side)', () => {
  it('computes line and document totals with discount and tax per line', () => {
    const product: PoPricingProduct = {
      id: 'p1',
      name: 'A',
      isActive: true,
      baseUnitId: 'PCS',
      purchasePrice: '10',
      taxRate: '19',
      purchaseUnits: [{ unitId: 'CTN', factor: '6' }],
    };
    const lines = [
      resolvePoLine({ productId: 'p1', quantity: '3' }, product), // 30.00, tax 5.70
      resolvePoLine({ productId: 'p1', unitId: 'CTN', quantity: '2', discountPct: '10' }, product), // 2 x 60 -10% = 108.00, tax 20.52
      resolvePoLine({ productId: 'p1', quantity: '1', unitPrice: '3.333' }, { ...product, taxRate: '7' }), // 3.33, tax 0.23
    ];
    const t = computeTotals(lines);
    expect(t.lines.map((l) => l.lineSubtotal.toFixed(2))).toEqual(['30.00', '108.00', '3.33']);
    expect(t.lines.map((l) => l.lineTax.toFixed(2))).toEqual(['5.70', '20.52', '0.23']);
    expect(t.subtotal.toFixed(2)).toBe('141.33');
    expect(t.discountTotal.toFixed(2)).toBe('12.00');
    expect(t.taxTotal.toFixed(2)).toBe('26.45');
    expect(t.total.toFixed(2)).toBe('167.78');
  });
});

describe('suggested orders', () => {
  const unit = { id: 'u', code: 'PCS', name: 'Piece' };
  const acme = { id: 's-acme', code: 'SUP-00001', name: 'Acme' };
  const beta = { id: 's-beta', code: 'SUP-00002', name: 'Beta' };
  const cand = (over: Partial<SuggestionCandidate> & { id: string }): SuggestionCandidate => ({
    product: { id: over.id, sku: over.id.toUpperCase(), name: `Product ${over.id}` },
    unit,
    minStock: '10',
    stock: '0',
    onOrder: '0',
    purchasePrice: '2',
    taxRate: '19',
    preferredSupplier: null,
    lastOrderSupplier: null,
    ...over,
  });

  it('suggests minStock - stock - on order, rounded up to a whole unit', () => {
    expect(suggestedQuantity('10', '3').toString()).toBe('7');
    expect(suggestedQuantity('10', '3.2').toString()).toBe('7');
    expect(suggestedQuantity('10', '3', '4').toString()).toBe('3');
    expect(suggestedQuantity('10', '12').toString()).toBe('0');
    expect(suggestedQuantity('10', '-5').toString()).toBe('15');
  });

  it('groups by preferred supplier, then last order supplier, then "no supplier"', () => {
    const groups = buildSuggestionGroups([
      cand({ id: 'a', preferredSupplier: beta, lastOrderSupplier: acme }),
      cand({ id: 'b', lastOrderSupplier: acme }),
      cand({ id: 'c' }),
      cand({ id: 'd', preferredSupplier: acme }),
    ]);
    expect(groups.map((g) => g.supplier?.name ?? null)).toEqual(['Acme', 'Beta', null]);
    expect(groups[0].lines.map((l) => [l.product.id, l.source])).toEqual([
      ['b', 'last_order'],
      ['d', 'preferred'],
    ]);
    expect(groups[1].lines.map((l) => [l.product.id, l.source])).toEqual([['a', 'preferred']]);
    expect(groups[2].lines.map((l) => [l.product.id, l.source])).toEqual([['c', 'none']]);
  });

  it('skips products at or above their minimum, covered by open orders, or without minimum', () => {
    const groups = buildSuggestionGroups([
      cand({ id: 'ok', stock: '10' }),
      cand({ id: 'covered', stock: '4', onOrder: '6' }),
      cand({ id: 'nomin', minStock: '0', stock: '-3' }),
      cand({ id: 'low', stock: '4', onOrder: '2' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].lines.map((l) => [l.product.id, l.suggestedQty])).toEqual([['low', '4']]);
  });

  it('computes line and group estimated subtotals', () => {
    const [g] = buildSuggestionGroups([
      cand({ id: 'a', preferredSupplier: acme, stock: '7', purchasePrice: '1.255' }), // 3 x 1.255 = 3.765 -> 3.77
      cand({ id: 'b', preferredSupplier: acme, stock: '0', purchasePrice: '2' }), // 10 x 2 = 20.00
    ]);
    expect(g.lines.map((l) => l.lineSubtotal)).toEqual(['3.77', '20.00']);
    expect(g.estimatedSubtotal).toBe('23.77');
  });
});

describe('suppliers', () => {
  it('generates the next SUP code, ignoring custom codes', () => {
    expect(nextSupplierCode([])).toBe('SUP-00001');
    expect(nextSupplierCode(['SUP-00007', 'ACME', 'SUP-00002', 'SUP-X'])).toBe('SUP-00008');
  });

  it('balance due = total - amount paid of the open bills, 0 without bills', () => {
    expect(balanceDue(null, null).toString()).toBe('0');
    expect(balanceDue(D('1500.00'), D('400.50')).toFixed(2)).toBe('1099.50');
  });
});
