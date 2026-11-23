import { HttpException } from '@nestjs/common';
import { ALL_PERMISSIONS, PermissionCode } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { assertDeleteAllowed, assertUpdateAllowed, RolesService } from './roles.service';

const actor: RequestUser = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@test',
  fullName: 'Admin',
  roles: ['Admin'],
  permissions: new Set<PermissionCode>(['admin.roles.manage']),
};

const adminRole = { name: 'Admin', isSystem: true, _count: { users: 1 } };
const customRole = { name: 'Cashier', isSystem: false, _count: { users: 0 } };

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return ((e as HttpException).getResponse() as { code?: string }).code;
  }
  return undefined;
}

describe('role rules', () => {
  it('refuses to delete a system role', () => {
    expect(codeOf(() => assertDeleteAllowed({ ...adminRole, _count: { users: 0 } }))).toBe(
      'ROLE_SYSTEM',
    );
  });

  it('refuses to delete a role still assigned to users, with a clear message', () => {
    let message = '';
    try {
      assertDeleteAllowed({ ...customRole, _count: { users: 3 } });
    } catch (e) {
      message = (e as HttpException).message;
      expect(((e as HttpException).getResponse() as { code: string }).code).toBe('ROLE_IN_USE');
      expect((e as HttpException).getStatus()).toBe(409);
    }
    expect(message).toContain('3 user(s)');
  });

  it('allows deleting an unassigned custom role', () => {
    expect(() => assertDeleteAllowed(customRole)).not.toThrow();
  });

  it('refuses to rename a system role', () => {
    expect(codeOf(() => assertUpdateAllowed(adminRole, { name: 'Boss' }))).toBe('ROLE_SYSTEM');
    expect(() => assertUpdateAllowed(adminRole, { name: 'Admin' })).not.toThrow();
  });

  it('keeps every permission on the Admin role', () => {
    const fewer = ALL_PERMISSIONS.filter((p) => p !== 'admin.users.manage');
    expect(codeOf(() => assertUpdateAllowed(adminRole, { permissions: fewer }))).toBe(
      'ROLE_ADMIN_LOCKED',
    );
    expect(() => assertUpdateAllowed(adminRole, { permissions: ALL_PERMISSIONS })).not.toThrow();
  });

  it('lets a custom role lose permissions', () => {
    expect(() => assertUpdateAllowed(customRole, { permissions: [] })).not.toThrow();
  });
});

describe('RolesService', () => {
  it('groups every permission by module', () => {
    const groups = new RolesService({} as PrismaService).listPermissions();
    expect(groups.map((g) => g.module)[0]).toBe('dashboard');
    expect(groups.flatMap((g) => g.permissions).length).toBe(ALL_PERMISSIONS.length);
  });

  it('rejects a duplicate role name (case-insensitive)', async () => {
    const service = new RolesService({
      role: { findFirst: jest.fn().mockResolvedValue({ name: 'Cashier' }) },
    } as unknown as PrismaService);
    await expect(
      service.create({ name: 'cashier', permissions: [] }, actor),
    ).rejects.toMatchObject({ response: { code: 'ROLE_NAME_TAKEN' } });
  });

  it('does not delete the Admin role', async () => {
    const del = jest.fn();
    const service = new RolesService({
      role: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'r1',
          name: 'Admin',
          description: null,
          isSystem: true,
          permissions: [],
          _count: { users: 0, permissions: 0 },
        }),
        delete: del,
      },
    } as unknown as PrismaService);
    await expect(service.remove('r1', actor)).rejects.toMatchObject({
      response: { code: 'ROLE_SYSTEM' },
    });
    expect(del).not.toHaveBeenCalled();
  });
});
