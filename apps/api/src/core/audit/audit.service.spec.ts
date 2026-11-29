import { Prisma } from '@prisma/client';
import { AuditService, buildAuditWhere } from './audit.service';
import type { PrismaService } from '../../prisma/prisma.service';

describe('AuditService.log', () => {
  it('writes inside the given transaction', async () => {
    const prismaCreate = jest.fn();
    const txCreate = jest.fn();
    const service = new AuditService({ auditLog: { create: prismaCreate } } as unknown as PrismaService);
    await service.log({ id: 'u1' }, 'Product', 'update', { a: 1 }, null, {
      entityId: 'p1',
      tx: { auditLog: { create: txCreate } } as never,
    });
    expect(prismaCreate).not.toHaveBeenCalled();
    expect(txCreate).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        entity: 'Product',
        action: 'update',
        entityId: 'p1',
        before: { a: 1 },
        after: Prisma.DbNull,
        ip: null,
      },
    });
  });

  it('falls back to the main client and accepts a null user', async () => {
    const create = jest.fn();
    const service = new AuditService({ auditLog: { create } } as unknown as PrismaService);
    await service.log(null, 'System', 'login', null, { ok: true });
    expect(create.mock.calls[0][0].data.userId).toBeNull();
    expect(create.mock.calls[0][0].data.entityId).toBeNull();
  });
});

describe('buildAuditWhere', () => {
  it('maps filters', () => {
    expect(
      buildAuditWhere({ userId: 'u', entity: 'Product', action: 'update', entityId: 'x' }),
    ).toEqual({ userId: 'u', entity: 'Product', action: 'update', entityId: 'x' });
  });

  it('makes a date-only "to" inclusive of the whole day', () => {
    const w = buildAuditWhere({ from: '2026-11-01', to: '2026-11-30' });
    expect(w.createdAt).toEqual({
      gte: new Date('2026-11-01T00:00:00.000Z'),
      lt: new Date('2026-12-01T00:00:00.000Z'),
    });
  });

  it('keeps full timestamps as given', () => {
    const w = buildAuditWhere({ to: '2026-11-30T10:00:00Z' });
    expect(w.createdAt).toEqual({ lte: new Date('2026-11-30T10:00:00Z') });
  });
});
