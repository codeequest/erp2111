import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ALL_PERMISSIONS,
  ERP_MODULE_KEYS,
  PERMISSION_DEFINITIONS,
  isPermissionCode,
  type AdminPermissionGroup,
  type AdminRoleDetail,
  type AdminRoleListItem,
  type PermissionCode,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { audit } from '../../common/audit';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';
import { adminError, isFullAccessRole } from './admin-errors';

const roleInclude = {
  permissions: { include: { permission: { select: { code: true } } } },
  _count: { select: { users: true, permissions: true } },
} satisfies Prisma.RoleInclude;

type RoleRecord = Prisma.RoleGetPayload<{ include: typeof roleInclude }>;

/**
 * Roles & permissions administration.
 *  - the Admin role always holds every permission (its permissions cannot be edited)
 *  - system roles cannot be renamed or deleted; a role still assigned to a user cannot be deleted
 */
@Injectable()
export class RolesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every permission, grouped by module in menu order. */
  listPermissions(): AdminPermissionGroup[] {
    return ERP_MODULE_KEYS.map((module) => ({
      module,
      permissions: PERMISSION_DEFINITIONS.filter((p) => p.module === module).map((p) => ({
        code: p.code,
        description: p.description,
      })),
    })).filter((g) => g.permissions.length > 0);
  }

  async list(): Promise<AdminRoleListItem[]> {
    const roles = await this.prisma.role.findMany({
      include: roleInclude,
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
    return roles.map(toListItem);
  }

  async get(id: string): Promise<AdminRoleDetail> {
    return toDetail(await this.find(id));
  }

  async create(dto: CreateRoleDto, user: RequestUser): Promise<AdminRoleDetail> {
    await this.assertNameFree(dto.name);
    const permissionIds = await this.permissionIds(dto.permissions);
    const created = await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          name: dto.name,
          description: dto.description ?? null,
          isSystem: false,
          permissions: { create: permissionIds.map((permissionId) => ({ permissionId })) },
        },
        include: roleInclude,
      });
      await audit(tx, user, 'create', 'Role', role.id, null, snapshot(role));
      return role;
    });
    return toDetail(created);
  }

  async update(id: string, dto: UpdateRoleDto, user: RequestUser): Promise<AdminRoleDetail> {
    const existing = await this.find(id);
    assertUpdateAllowed(existing, dto);
    if (dto.name !== undefined && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      await this.assertNameFree(dto.name, id);
    }
    const permissionIds =
      dto.permissions !== undefined && !isFullAccessRole(existing)
        ? await this.permissionIds(dto.permissions)
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (permissionIds) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({ roleId: id, permissionId })),
        });
      }
      const role = await tx.role.update({
        where: { id },
        data: { name: dto.name, description: dto.description },
        include: roleInclude,
      });
      const before = snapshot(existing);
      const after = snapshot(role);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await audit(tx, user, 'update', 'Role', id, before, after);
      }
      return role;
    });
    return toDetail(updated);
  }

  async remove(id: string, user: RequestUser): Promise<void> {
    const existing = await this.find(id);
    assertDeleteAllowed(existing);
    await this.prisma.$transaction(async (tx) => {
      await tx.role.delete({ where: { id } });
      await audit(tx, user, 'delete', 'Role', id, snapshot(existing), null);
    });
  }

  private async find(id: string): Promise<RoleRecord> {
    const role = await this.prisma.role.findUnique({ where: { id }, include: roleInclude });
    if (!role) throw new NotFoundException('Role not found');
    return role;
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const clash = await this.prisma.role.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash) throw adminError('ROLE_NAME_TAKEN', `A role named "${clash.name}" already exists`);
  }

  private async permissionIds(codes: PermissionCode[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows = await this.prisma.permission.findMany({
      where: { code: { in: codes } },
      select: { id: true },
    });
    // Codes are validated by the DTO; a mismatch means the database was not seeded.
    if (rows.length !== codes.length) {
      throw new NotFoundException('Some permissions are missing from the database: run the seed');
    }
    return rows.map((r) => r.id);
  }
}

// ── Rules (exported for the unit tests) ────────────────────────────────────

export function assertUpdateAllowed(
  role: { name: string; isSystem: boolean },
  dto: { name?: string; permissions?: PermissionCode[] },
) {
  if (role.isSystem && dto.name !== undefined && dto.name !== role.name) {
    throw adminError('ROLE_SYSTEM', `"${role.name}" is a system role and cannot be renamed`);
  }
  if (isFullAccessRole(role) && dto.permissions !== undefined) {
    const given = new Set(dto.permissions);
    if (ALL_PERMISSIONS.some((p) => !given.has(p))) {
      throw adminError(
        'ROLE_ADMIN_LOCKED',
        `The "${role.name}" role always keeps every permission`,
      );
    }
  }
}

export function assertDeleteAllowed(role: {
  name: string;
  isSystem: boolean;
  _count: { users: number };
}) {
  if (role.isSystem) {
    throw adminError('ROLE_SYSTEM', `"${role.name}" is a system role and cannot be deleted`);
  }
  if (role._count.users > 0) {
    throw adminError(
      'ROLE_IN_USE',
      `"${role.name}" is still assigned to ${role._count.users} user(s): remove it from them first`,
    );
  }
}

function codesOf(role: RoleRecord): PermissionCode[] {
  return role.permissions
    .map((p) => p.permission.code)
    .filter(isPermissionCode)
    .sort();
}

function toListItem(role: RoleRecord): AdminRoleListItem {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isFullAccess: isFullAccessRole(role),
    userCount: role._count.users,
    permissionCount: role._count.permissions,
  };
}

function toDetail(role: RoleRecord): AdminRoleDetail {
  return { ...toListItem(role), permissions: codesOf(role) };
}

function snapshot(role: RoleRecord) {
  return { name: role.name, description: role.description, permissions: codesOf(role) };
}
