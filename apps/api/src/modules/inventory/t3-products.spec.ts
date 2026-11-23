import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PermissionCode } from '@erp/shared';
import { RequestUser } from '../../common/types/request-user';
import { PrismaService } from '../../prisma/prisma.service';
import { readSheet, writeWorkbook } from '../../common/excel';
import { adjustPrice, computeMargin, costBasis, roundToStep } from './product-margin';
import { ProductsService, toListItem } from './products.service';
import { ProductTransferService } from './product-transfer.service';
import { ProductBulkService } from './product-bulk.service';
import { ProductHistoryService } from './product-history.service';
import { CatalogService } from './catalog.service';
import { ListProductsQueryDto } from './dto/product.dto';
import { BulkPriceDto } from './dto/phase3.dto';

const D = (v: string | number) => new Prisma.Decimal(v);

const userWith = (...perms: PermissionCode[]): RequestUser => ({
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test User',
  roles: [],
  permissions: new Set(perms),
});
const costViewer = userWith(
  'inventory.product.read',
  'inventory.product.write',
  'inventory.cost.view',
);
const clerk = userWith('inventory.product.read', 'inventory.product.write');

const UNIT = { id: '22222222-2222-2222-2222-222222222222', code: 'PCS', name: 'Piece' };

const product = {
  id: '11111111-1111-1111-1111-111111111111',
  sku: 'SKU-1',
  barcode: null,
  name: 'Olive oil',
  description: null,
  categoryId: null,
  baseUnitId: UNIT.id,
  taxRateId: null,
  salePrice: D('12.5'),
  averageCost: D(0),
  purchasePrice: D('10'),
  preferredSupplierId: null,
  minStock: D(0),
  imageFile: null,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  category: null,
  baseUnit: UNIT,
};

describe('margins', () => {
  it('uses the average cost once there is one, else the purchase price', () => {
    expect(costBasis(D('7.25'), D('10')).toString()).toBe('7.25');
    expect(costBasis(D(0), D('10')).toString()).toBe('10');
  });

  it('computes profit and margin on the sale price', () => {
    const m = computeMargin(D('12.5'), D(0), D('10'));
    expect(m.cost.toString()).toBe('10');
    expect(m.profit.toString()).toBe('2.5');
    expect(m.marginPercent!.toFixed(2)).toBe('20.00');

    const avg = computeMargin(D('3'), D('1'), D('2'));
    expect(avg.profit.toString()).toBe('2');
    expect(avg.marginPercent!.toFixed(2)).toBe('66.67');
  });

  it('gives a negative margin when selling below cost and none for a free product', () => {
    expect(computeMargin(D('8'), D(0), D('10')).marginPercent!.toFixed(2)).toBe('-25.00');
    expect(computeMargin(D(0), D(0), D('10')).marginPercent).toBeNull();
  });

  it('rounds adjusted prices to the chosen step, half up', () => {
    expect(roundToStep(D('12.34'), D('0.05')).toString()).toBe('12.35');
    expect(roundToStep(D('12.325'), D('0.01')).toString()).toBe('12.33');
    expect(adjustPrice(D('10'), D('5'), D('0.01')).toString()).toBe('10.5');
    expect(adjustPrice(D('9.99'), D('10'), D('1')).toString()).toBe('11');
    expect(adjustPrice(D('100'), D('-12.5'), D('0.5')).toString()).toBe('87.5');
  });
});

describe('cost fields in product responses', () => {
  it('leaves every cost figure out without inventory.cost.view', () => {
    const item = toListItem(product, D(4), false);
    for (const field of ['averageCost', 'purchasePrice', 'cost', 'profit', 'marginPercent']) {
      expect(item).not.toHaveProperty(field);
    }
  });

  it('adds purchase price, cost, profit and margin with inventory.cost.view', () => {
    expect(toListItem(product, D(4), true)).toMatchObject({
      averageCost: '0',
      purchasePrice: '10',
      cost: '10',
      profit: '2.5',
      marginPercent: '20.00',
    });
  });
});

describe('product writes: purchase price and supplier', () => {
  const service = (prisma: Record<string, unknown>) =>
    new ProductsService(prisma as unknown as PrismaService, {} as CatalogService);
  const dto = { sku: 'N-1', name: 'New', baseUnitId: UNIT.id, salePrice: '5' };

  it('refuses a purchase price from a user who cannot see costs', async () => {
    await expect(service({}).create({ ...dto, purchasePrice: '3' }, clerk)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service({}).update(product.id, { purchasePrice: '3' }, clerk),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('checks that the preferred supplier exists', async () => {
    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(null) },
      productUnit: { findFirst: jest.fn().mockResolvedValue(null) },
      unit: { findUnique: jest.fn().mockResolvedValue(UNIT) },
      supplier: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    await expect(
      service(prisma).create(
        { ...dto, preferredSupplierId: '33333333-3333-3333-3333-333333333333' },
        costViewer,
      ),
    ).rejects.toThrow(new BadRequestException('Supplier not found'));
  });
});

describe('product import preview (.xlsx)', () => {
  const existing = {
    id: product.id,
    sku: 'SKU-1',
    barcode: null,
    name: 'Olive oil',
    description: null,
    categoryId: null,
    baseUnitId: UNIT.id,
    taxRateId: null,
    salePrice: D('12.5'),
    minStock: D(0),
    purchasePrice: D('10'),
    isActive: true,
  };
  const other = {
    ...existing,
    id: '44444444-4444-4444-4444-444444444444',
    sku: 'SKU-2',
    name: 'Salt',
  };

  function setup() {
    const prisma = {
      product: { findMany: jest.fn().mockResolvedValue([existing, other]) },
      productUnit: { findMany: jest.fn().mockResolvedValue([]) },
      unit: { findMany: jest.fn().mockResolvedValue([UNIT]) },
      taxRate: { findMany: jest.fn().mockResolvedValue([]) },
      stockMove: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(),
    };
    const catalog = { listCategories: jest.fn().mockResolvedValue([]) };
    const service = new ProductTransferService(
      prisma as unknown as PrismaService,
      {} as ProductsService,
      catalog as unknown as CatalogService,
    );
    return { prisma, service };
  }

  const workbook = (withCost: boolean) =>
    writeWorkbook([
      {
        name: 'Products',
        columns: [
          { header: 'SKU', key: 'sku' },
          { header: 'Name', key: 'name' },
          { header: 'Base unit', key: 'unit' },
          { header: 'Sale price', key: 'price' },
          ...(withCost ? [{ header: 'Purchase price', key: 'cost' }] : []),
        ],
        rows: [
          { sku: 'NEW-1', name: 'Vinegar', unit: 'pcs', price: 4.2, cost: 3 },
          { sku: 'sku-1', name: 'Olive oil', unit: 'PCS', price: 13.9, cost: 10 },
          { sku: 'SKU-2', name: 'Salt', unit: 'PCS', price: 12.5, cost: 10 },
          { sku: 'BAD-1', name: 'Bad', unit: 'BOX', price: 'abc', cost: 1 },
          {},
          { sku: 'NEW-1', name: 'Twice', unit: 'PCS', price: 1, cost: 1 },
        ],
      },
    ]);

  it('reports creations, updates, unchanged rows and errors with their reason, writing nothing', async () => {
    const { prisma, service } = setup();
    const report = await service.importFile(await workbook(true), true, costViewer);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(report.dryRun).toBe(true);
    expect(report.format).toBe('xlsx');
    expect(report.totals).toEqual({ create: 1, update: 1, unchanged: 1, error: 2 });
    expect(report.rows).toEqual([
      { line: 2, sku: 'NEW-1', name: 'Vinegar', action: 'create', errors: [], changes: [] },
      {
        line: 3,
        sku: 'sku-1',
        name: 'Olive oil',
        action: 'update',
        errors: [],
        changes: ['salePrice'],
      },
      { line: 4, sku: 'SKU-2', name: 'Salt', action: 'unchanged', errors: [], changes: [] },
      {
        line: 5,
        sku: 'BAD-1',
        name: 'Bad',
        action: 'error',
        errors: ['unit "BOX" does not exist', 'sale_price "abc" is not a valid number'],
        changes: [],
      },
      // The empty Excel row 6 is skipped; line numbers stay the Excel ones.
      {
        line: 7,
        sku: 'NEW-1',
        name: 'Twice',
        action: 'error',
        errors: ['sku repeats line 2'],
        changes: [],
      },
    ]);
  });

  it('writes only the valid rows in one transaction when confirmed', async () => {
    const { prisma, service } = setup();
    const tx = {
      product: {
        create: jest.fn().mockResolvedValue({
          id: 'new-id',
          name: 'Vinegar',
          baseUnitId: UNIT.id,
          salePrice: D('4.2'),
          barcode: null,
          categoryId: null,
          taxRateId: null,
          minStock: D(0),
          purchasePrice: D(3),
          isActive: true,
        }),
        update: jest.fn(),
      },
      auditLog: { create: jest.fn() },
    };
    prisma.$transaction.mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx));

    const report = await service.importFile(await workbook(true), false, costViewer);
    expect(report.dryRun).toBe(false);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.product.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ sku: 'NEW-1', purchasePrice: '3', salePrice: '4.2' }),
    });
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: product.id },
      data: { name: 'Olive oil', baseUnitId: UNIT.id, salePrice: '13.9', purchasePrice: '10' },
    });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(2);
  });

  it('refuses a purchase_price column from a user who cannot see costs', async () => {
    const { service } = setup();
    await expect(service.importFile(await workbook(true), true, clerk)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.importFile(await workbook(false), true, clerk)).resolves.toMatchObject({
      totals: { create: 1, update: 1 },
    });
  });

  it('still imports CSV files through the same checks', async () => {
    const { service } = setup();
    const csv = 'sku;name;base_unit;sale_price\nNEW-2;Pepper;PCS;3,75\n';
    const report = await service.importFile(Buffer.from(csv), true, clerk);
    expect(report.format).toBe('csv');
    expect(report.rows[0]).toMatchObject({ action: 'create', name: 'Pepper' });
  });
});

describe('product export (.xlsx)', () => {
  function setup() {
    const prisma = {
      product: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { ...product, barcode: '6191234567890', baseUnit: UNIT, taxRate: null },
          ]),
      },
    };
    const products = { buildWhere: jest.fn().mockResolvedValue({ isActive: true }) };
    const catalog = { listCategories: jest.fn().mockResolvedValue([]) };
    const service = new ProductTransferService(
      prisma as unknown as PrismaService,
      products as unknown as ProductsService,
      catalog as unknown as CatalogService,
    );
    return { service, products };
  }
  const query = { status: 'active', sort: 'name', order: 'asc' } as ListProductsQueryDto;

  it('applies the list filters and leaves the cost columns out without inventory.cost.view', async () => {
    const { service, products } = setup();
    const sheet = await readSheet(await service.exportXlsx(query, clerk));
    expect(products.buildWhere).toHaveBeenCalledWith(query);
    expect(sheet.headers).toEqual([
      'sku',
      'barcode',
      'name',
      'description',
      'category',
      'base_unit',
      'tax_rate',
      'sale_price',
      'min_stock',
      'active',
    ]);
    expect(sheet.rows[0].values).toMatchObject({ barcode: '6191234567890', sale_price: '12.5' });
  });

  it('adds purchase price, cost, profit and margin with inventory.cost.view', async () => {
    const { service } = setup();
    const sheet = await readSheet(await service.exportXlsx(query, costViewer));
    expect(sheet.rows[0].values).toMatchObject({
      purchase_price: '10',
      average_cost: '0',
      cost: '10',
      profit: '2.5',
      margin_percent: '20',
    });
  });
});

describe('bulk price change', () => {
  const rows = [
    { id: 'a', sku: 'A', name: 'A', salePrice: D('10'), purchasePrice: D('8') },
    { id: 'b', sku: 'B', name: 'B', salePrice: D('0'), purchasePrice: D('0') },
  ];
  function setup() {
    const prisma = {
      category: { count: jest.fn().mockResolvedValue(1) },
      product: { findMany: jest.fn().mockResolvedValue(rows), count: jest.fn() },
      $transaction: jest.fn(),
    };
    const catalog = { categoryAndDescendantIds: jest.fn().mockResolvedValue(['cat', 'child']) };
    const service = new ProductBulkService(
      prisma as unknown as PrismaService,
      {} as ProductsService,
      catalog as unknown as CatalogService,
    );
    return { prisma, service, catalog };
  }
  const dto = (over: Partial<BulkPriceDto>): BulkPriceDto =>
    Object.assign(new BulkPriceDto(), {
      scope: 'category',
      categoryId: 'cat',
      percent: '5',
      ...over,
    });

  it('previews a category with its sub-categories without writing', async () => {
    const { prisma, service, catalog } = setup();
    const result = await service.bulkPrice(
      dto({ includeSubcategories: true, target: 'both', dryRun: true }),
      costViewer,
    );
    expect(catalog.categoryAndDescendantIds).toHaveBeenCalledWith('cat');
    expect(prisma.product.findMany.mock.calls[0][0].where).toEqual({
      categoryId: { in: ['cat', 'child'] },
      isActive: true,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(result).toEqual({
      dryRun: true,
      matched: 2,
      updated: 1,
      unchanged: 1,
      sample: [
        {
          id: 'a',
          sku: 'A',
          name: 'A',
          salePrice: { from: '10', to: '10.5' },
          purchasePrice: { from: '8', to: '8.4' },
        },
      ],
    });
  });

  it('writes one audit row per changed product', async () => {
    const { prisma, service } = setup();
    const tx = { product: { update: jest.fn() }, auditLog: { create: jest.fn() } };
    prisma.$transaction.mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx));
    await service.bulkPrice(dto({ rounding: '1' }), clerk);
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: 'a' },
      data: { salePrice: D('11') },
    });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create.mock.calls[0][0].data).toMatchObject({
      entity: 'Product',
      entityId: 'a',
      before: { salePrice: '10' },
      after: { salePrice: '11' },
    });
  });

  it('needs inventory.cost.view to change purchase prices', async () => {
    const { service } = setup();
    await expect(service.bulkPrice(dto({ target: 'purchase' }), clerk)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('history hides cost changes without inventory.cost.view', () => {
  it('drops purchase price changes, and entries left empty', async () => {
    const prisma = {
      product: { count: jest.fn().mockResolvedValue(1) },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: BigInt(2),
            action: 'bulk price 5%',
            user: null,
            createdAt: new Date(),
            before: { purchasePrice: '8' },
            after: { purchasePrice: '8.4' },
          },
          {
            id: BigInt(1),
            action: 'update',
            user: null,
            createdAt: new Date(),
            before: { salePrice: '10', purchasePrice: '7' },
            after: { salePrice: '11', purchasePrice: '8' },
          },
        ]),
      },
    };
    const service = new ProductHistoryService(prisma as unknown as PrismaService);
    const hidden = await service.history(product.id, clerk);
    expect(hidden).toHaveLength(1);
    expect(hidden[0].changes).toEqual([{ field: 'salePrice', from: '10', to: '11' }]);

    const shown = await service.history(product.id, costViewer);
    expect(shown).toHaveLength(2);
  });
});
