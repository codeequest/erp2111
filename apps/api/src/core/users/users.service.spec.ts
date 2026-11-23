import { PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { UsersService } from './users.service';

// argon2 hashing is slow when the whole suite runs in parallel.
jest.setTimeout(30_000);

const ME = '00000000-0000-0000-0000-000000000001';
const OTHER = '00000000-0000-0000-0000-000000000002';

const actor: RequestUser = {
  id: ME,
  email: 'admin@test',
  fullName: 'Admin',
  roles: ['Admin'],
  permissions: new Set<PermissionCode>(['admin.users.manage']),
};

const ADMIN = { id: 'role-admin', name: 'Admin', isSystem: true };
const CLERK = { id: 'role-clerk', name: 'Sales clerk', isSystem: false };

function userRecord(id: string, roles = [ADMIN], isActive = true) {
  return {
    id,
    email: `${id}@test`,
    fullName: 'Someone',
    isActive,
    lastLoginAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    roles: roles.map((role) => ({ role })),
  };
}

/** Prisma mock whose $transaction runs the callback with the same mock. */
function mockPrisma(overrides: Record<string, unknown> = {}) {
  const prisma: Record<string, unknown> = {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(1),
      update: jest.fn(),
      create: jest.fn(),
    },
    role: { findMany: jest.fn() },
    userRole: { deleteMany: jest.fn(), createMany: jest.fn() },
    refreshToken: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
    auditLog: { create: jest.fn() },
    ...overrides,
  };
  prisma.$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return prisma as any;
}

describe('UsersService', () => {
  it('refuses to let an admin deactivate themselves', async () => {
    const prisma = mockPrisma();
    await expect(new UsersService(prisma as PrismaService).deactivate(ME, actor)).rejects.toMatchObject({
      response: { code: 'SELF_DEACTIVATE' },
      status: 403,
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('deactivates another user, revokes their refresh tokens and audits it', async () => {
    const prisma = mockPrisma();
    prisma.user.findUnique.mockResolvedValue(userRecord(OTHER, [CLERK]));
    prisma.user.update.mockResolvedValue(userRecord(OTHER, [CLERK], false));
    const res = await new UsersService(prisma as PrismaService).deactivate(OTHER, actor);
    expect(res.isActive).toBe(false);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: OTHER, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.auditLog.create.mock.calls[0][0].data.action).toBe('deactivate');
  });

  it('refuses to deactivate the last active administrator', async () => {
    const prisma = mockPrisma();
    prisma.user.findUnique.mockResolvedValue(userRecord(OTHER, [ADMIN]));
    prisma.user.count.mockResolvedValue(0);
    await expect(new UsersService(prisma as PrismaService).deactivate(OTHER, actor)).rejects.toMatchObject({
      response: { code: 'LAST_ADMIN' },
    });
  });

  it('refuses to remove the Admin role from yourself', async () => {
    const prisma = mockPrisma();
    prisma.user.findUnique.mockResolvedValue(userRecord(ME, [ADMIN]));
    prisma.role.findMany.mockResolvedValue([CLERK]);
    await expect(
      new UsersService(prisma as PrismaService).update(ME, { roleIds: [CLERK.id] }, actor),
    ).rejects.toMatchObject({ response: { code: 'SELF_REMOVE_ADMIN' } });
  });

  it('rejects an email already used by another user', async () => {
    const prisma = mockPrisma();
    prisma.user.findFirst.mockResolvedValue({ id: OTHER });
    await expect(
      new UsersService(prisma as PrismaService).create(
        { email: 'taken@test', fullName: 'X', password: 'longenough', roleIds: [CLERK.id] },
        actor,
      ),
    ).rejects.toMatchObject({ response: { code: 'EMAIL_TAKEN' }, status: 409 });
  });

  it('rejects unknown roles', async () => {
    const prisma = mockPrisma();
    prisma.role.findMany.mockResolvedValue([]);
    await expect(
      new UsersService(prisma as PrismaService).create(
        { email: 'new@test', fullName: 'X', password: 'longenough', roleIds: [CLERK.id] },
        actor,
      ),
    ).rejects.toMatchObject({ response: { code: 'ROLE_NOT_FOUND' } });
  });

  it('resets a password, revokes sessions and never logs the password or hash', async () => {
    const prisma = mockPrisma();
    prisma.user.findUnique.mockResolvedValue(userRecord(OTHER, [CLERK]));
    await new UsersService(prisma as PrismaService).resetPassword(OTHER, { password: 'N3wPassword!' }, actor);
    const hash = prisma.user.update.mock.calls[0][0].data.passwordHash as string;
    expect(hash).toMatch(/^\$argon2/);
    expect(prisma.refreshToken.updateMany).toHaveBeenCalled();
    const logged = JSON.stringify(prisma.auditLog.create.mock.calls[0][0].data);
    expect(logged).not.toContain('N3wPassword!');
    expect(logged).not.toContain(hash);
    expect(logged).toContain('reset_password');
  });

  it('creates a user without the hash in the audit log', async () => {
    const prisma = mockPrisma();
    prisma.role.findMany.mockResolvedValue([CLERK]);
    prisma.user.create.mockResolvedValue(userRecord(OTHER, [CLERK]));
    const res = await new UsersService(prisma as PrismaService).create(
      { email: 'new@test', fullName: 'X', password: 'longenough', roleIds: [CLERK.id] },
      actor,
    );
    expect(res).not.toHaveProperty('passwordHash');
    const logged = JSON.stringify(prisma.auditLog.create.mock.calls[0][0].data);
    expect(logged).not.toContain('argon2');
    expect(logged).not.toContain('longenough');
  });
});
