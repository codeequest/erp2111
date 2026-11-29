import { ConflictException } from '@nestjs/common';
import { PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { deactivationError, WarehousesService } from './warehouses.service';

const user: RequestUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'u@test',
  fullName: 'Test User',
  roles: [],
  permissions: new Set<PermissionCode>(['inventory.warehouse.manage']),
};

interface Wh {
  id: string;
  code: string;
  name: string;
  address: string | null;
  isActive: boolean;
  isDefault: boolean;
  createdAt: Date;
}

/**
 * In-memory stand-in for the Prisma calls the service makes. It enforces the
 * partial unique index (only one isDefault = true) like PostgreSQL does, and
 * records whether writes happened inside $transaction.
 */
function fakePrisma(initial: Wh[], stocked: Record<string, number> = {}) {
  const rows = initial.map((w) => ({ ...w }));
  const log: string[] = [];
  let inTx = false;
  const checkDefault = () => {
    if (rows.filter((r) => r.isDefault).length > 1) throw new Error('unique default violated');
  };
  const match = (r: Wh, where: any = {}) =>
    Object.entries(where).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && 'not' in v) return (r as any)[k] !== v.not;
      if (v && typeof v === 'object' && 'in' in v) return v.in.includes((r as any)[k]);
      return (r as any)[k] === v;
    });
  const warehouse = {
    findUnique: async ({ where }: any) => rows.find((r) => match(r, where)) ?? null,
    findUniqueOrThrow: async ({ where }: any) => {
      const r = rows.find((x) => match(x, where));
      if (!r) throw new Error('not found');
      return r;
    },
    findMany: async ({ where }: any = {}) => rows.filter((r) => match(r, where)),
    count: async ({ where }: any) => rows.filter((r) => match(r, where)).length,
    create: async ({ data }: any) => {
      log.push(`create:${data.code}:${inTx}`);
      const w = { id: `id-${data.code}`, createdAt: new Date(), isActive: true, ...data };
      rows.push(w);
      checkDefault();
      return w;
    },
    update: async ({ where, data }: any) => {
      log.push(`update:${where.id}:${JSON.stringify(data)}:${inTx}`);
      const r = rows.find((x) => x.id === where.id)!;
      Object.assign(r, data);
      checkDefault();
      return r;
    },
    updateMany: async ({ where, data }: any) => {
      log.push(`updateMany:${JSON.stringify(data)}:${inTx}`);
      rows.filter((r) => match(r, where)).forEach((r) => Object.assign(r, data));
      return { count: 1 };
    },
  };
  const stockBalance = {
    groupBy: async ({ where }: any) =>
      (where.warehouseId.in as string[])
        .filter((id) => stocked[id])
        .map((id) => ({ warehouseId: id, _count: { _all: stocked[id] } })),
  };
  const tx = {
    warehouse,
    stockBalance,
    auditLog: { create: async ({ data }: any) => log.push(`audit:${data.action}:${data.entityId}`) },
    $executeRaw: async () => {
      log.push('lock');
      return 0;
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
      inTx = true;
      try {
        return await fn(tx);
      } finally {
        inTx = false;
      }
    },
  };
  return { prisma: prisma as unknown as PrismaService, rows, log };
}

const wh = (id: string, extra: Partial<Wh> = {}): Wh => ({
  id,
  code: id.toUpperCase(),
  name: `Warehouse ${id}`,
  address: null,
  isActive: true,
  isDefault: false,
  createdAt: new Date('2026-01-01'),
  ...extra,
});

describe('WarehousesService — single default warehouse', () => {
  it('switches the default in one transaction: clears the old one before setting the new one', async () => {
    const { prisma, rows, log } = fakePrisma([wh('a', { isDefault: true }), wh('b')]);
    const res = await new WarehousesService(prisma).setDefault('b', user);

    expect(res.isDefault).toBe(true);
    expect(rows.filter((r) => r.isDefault).map((r) => r.id)).toEqual(['b']);
    const writes = log.filter((l) => l.startsWith('update'));
    expect(writes[0]).toMatch(/^updateMany:.*"isDefault":false.*:true$/);
    expect(writes[1]).toMatch(/^update:b:.*"isDefault":true.*:true$/);
    expect(log[0]).toBe('lock');
    expect(log).toContain('audit:set-default:b');
    expect(log).toContain('audit:unset-default:a');
  });

  it('does nothing when the warehouse is already the default', async () => {
    const { prisma, log } = fakePrisma([wh('a', { isDefault: true })]);
    await new WarehousesService(prisma).setDefault('a', user);
    expect(log.filter((l) => l.startsWith('update') || l.startsWith('audit'))).toEqual([]);
  });

  it('refuses to make an inactive warehouse the default', async () => {
    const { prisma, rows } = fakePrisma([wh('a', { isDefault: true }), wh('b', { isActive: false })]);
    await expect(new WarehousesService(prisma).setDefault('b', user)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(rows.find((r) => r.id === 'a')!.isDefault).toBe(true);
  });

  it('makes the first warehouse the default, and moves the default when asked on create', async () => {
    const { prisma, rows } = fakePrisma([]);
    const svc = new WarehousesService(prisma);
    expect((await svc.create({ code: 'W1', name: 'One' }, user)).isDefault).toBe(true);
    expect((await svc.create({ code: 'W2', name: 'Two' }, user)).isDefault).toBe(false);
    expect((await svc.create({ code: 'W3', name: 'Three', isDefault: true }, user)).isDefault).toBe(
      true,
    );
    expect(rows.filter((r) => r.isDefault).map((r) => r.code)).toEqual(['W3']);
  });

  it('refuses a duplicate code', async () => {
    const { prisma } = fakePrisma([wh('a', { isDefault: true })]);
    await expect(
      new WarehousesService(prisma).create({ code: 'A', name: 'Again' }, user),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('WarehousesService — deactivation', () => {
  it('refuses to deactivate the default warehouse', async () => {
    const { prisma } = fakePrisma([wh('a', { isDefault: true })]);
    await expect(
      new WarehousesService(prisma).update('a', { isActive: false }, user),
    ).rejects.toThrow(/default warehouse/);
  });

  it('refuses to deactivate a warehouse that still holds stock', async () => {
    const { prisma } = fakePrisma([wh('a', { isDefault: true }), wh('b')], { b: 3 });
    await expect(
      new WarehousesService(prisma).update('b', { isActive: false }, user),
    ).rejects.toThrow(/3 product/);
  });

  it('deactivates an empty, non-default warehouse and audits it', async () => {
    const { prisma, rows, log } = fakePrisma([wh('a', { isDefault: true }), wh('b')]);
    const res = await new WarehousesService(prisma).update('b', { isActive: false }, user);
    expect(res.isActive).toBe(false);
    expect(rows.find((r) => r.id === 'b')!.isActive).toBe(false);
    expect(log).toContain('audit:deactivate:b');
  });
});

describe('deactivationError', () => {
  it('lists the reasons in order', () => {
    expect(deactivationError({ isDefault: true }, 0)).toMatch(/default/);
    expect(deactivationError({ isDefault: false }, 2)).toMatch(/2 product/);
    expect(deactivationError({ isDefault: false }, 0)).toBeNull();
  });
});
