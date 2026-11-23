import { PrismaClient } from '@prisma/client';
import { formatSequenceNumber } from '@erp/shared';
import { SequenceService } from './sequence.service';
import type { PrismaService } from '../../prisma/prisma.service';

describe('formatSequenceNumber', () => {
  it('pads and adds the year when asked', () => {
    expect(formatSequenceNumber('INV', 2026, 42, 5, true)).toBe('INV-2026-00042');
    expect(formatSequenceNumber('INV', 2026, 42, 5, false)).toBe('INV-00042');
    expect(formatSequenceNumber('PO', 2026, 123456, 3, false)).toBe('PO-123456');
  });
});

describe('SequenceService.next (mocked transaction)', () => {
  function mockTx(rows: unknown[][]) {
    const queue = [...rows];
    const sql: string[] = [];
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray) => {
        sql.push(strings.join('?'));
        return Promise.resolve(queue.shift() ?? []);
      }),
      $executeRaw: jest.fn((strings: TemplateStringsArray, ..._values: unknown[]) => {
        sql.push(strings.join('?'));
        return Promise.resolve(1);
      }),
    };
    return { tx, sql };
  }
  const service = new SequenceService({} as PrismaService);

  it('locks the row, increments it and formats the number', async () => {
    const { tx, sql } = mockTx([
      [{ id: 'a', prefix: 'INV', next_number: 42, padding: 5, include_year: true }],
    ]);
    const n = await service.next('CUSTOMER_INVOICE', tx as never, new Date(2026, 3, 1));
    expect(n).toBe('INV-2026-00042');
    expect(sql[0]).toContain('FOR UPDATE');
    expect(sql[1]).toContain('next_number = next_number + 1');
  });

  it('creates the year row from the previous year format, then locks it', async () => {
    const { tx, sql } = mockTx([
      [], // no row for 2027
      [{ prefix: 'FAC', padding: 4, include_year: false }], // previous year format
      [{ id: 'b', prefix: 'FAC', next_number: 1, padding: 4, include_year: false }],
    ]);
    const n = await service.next('CUSTOMER_INVOICE', tx as never, new Date(2027, 0, 1));
    expect(n).toBe('FAC-0001');
    expect(sql.some((s) => s.includes('ON CONFLICT (doc_type, year) DO NOTHING'))).toBe(true);
  });

  it('uses the built-in defaults when no previous year exists', async () => {
    const { tx } = mockTx([
      [],
      [],
      [{ id: 'c', prefix: 'PO', next_number: 1, padding: 5, include_year: true }],
    ]);
    const n = await service.next('PURCHASE_ORDER', tx as never, new Date(2030, 6, 1));
    expect(n).toBe('PO-2030-00001');
    const insertArgs = (tx.$executeRaw.mock.calls[0] as unknown[]).slice(1);
    expect(insertArgs).toEqual(expect.arrayContaining(['PURCHASE_ORDER', 2030, 'PO', 5, true]));
  });
});

/**
 * Real database: N parallel transactions must get N distinct consecutive numbers,
 * a rolled-back transaction must not leave a gap, and a new year inherits the format.
 * Uses years 2998/2999 (never used by real documents) and removes its rows afterwards.
 * Skipped when the database is unreachable.
 */
describe('SequenceService.next (real PostgreSQL)', () => {
  const prisma = new PrismaClient();
  let available = false;
  const YEARS = [2998, 2999];
  const TYPE = 'STOCK_TRANSFER' as const;

  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      available = true;
      await prisma.documentSequence.deleteMany({ where: { docType: TYPE, year: { in: YEARS } } });
    } catch {
      available = false;
    }
  });

  afterAll(async () => {
    if (available) {
      await prisma.documentSequence.deleteMany({ where: { docType: TYPE, year: { in: YEARS } } });
    }
    await prisma.$disconnect();
  });

  it('gives distinct consecutive numbers under concurrency, without gaps', async () => {
    if (!available) {
      console.warn('database unreachable: concurrency test skipped');
      return;
    }
    const service = new SequenceService(prisma as unknown as PrismaService);
    await prisma.documentSequence.create({
      data: { docType: TYPE, year: 2998, prefix: 'TST', padding: 3, includeYear: false, nextNumber: 7 },
    });
    const date = new Date(2999, 5, 15);
    const N = 12;

    // The 2999 row does not exist yet: every transaction races to create it.
    const results = await Promise.all(
      Array.from({ length: N }, () =>
        prisma.$transaction((tx) => service.next(TYPE, tx, date), { timeout: 20000, maxWait: 20000 }),
      ),
    );
    const expected = Array.from({ length: N }, (_, i) => `TST-${String(i + 1).padStart(3, '0')}`);
    expect([...results].sort()).toEqual(expected);

    // A rollback gives the number back.
    await expect(
      prisma.$transaction(async (tx) => {
        await service.next(TYPE, tx, date);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    const after = await prisma.$transaction((tx) => service.next(TYPE, tx, date));
    expect(after).toBe(`TST-${String(N + 1).padStart(3, '0')}`);
  }, 60000);
});
