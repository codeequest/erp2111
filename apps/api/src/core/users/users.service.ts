import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import {
  ADMIN_ROLE_NAME,
  type AdminCreateUserResponse,
  type AdminRoleOption,
  type AdminUserDetail,
  type AdminUserListItem,
  type Paginated,
  type WelcomeEmailStatus,
} from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { audit } from '../../common/audit';
import { adminError, isFullAccessRole } from '../roles/admin-errors';
import { MailService } from '../mail/mail.service';
import { CreateUserDto, ListUsersQueryDto, ResetPasswordDto, UpdateUserDto } from './dto/user.dto';

/** Never select passwordHash: it must not reach a response or the audit log. */
const userSelect = {
  id: true,
  email: true,
  fullName: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  roles: {
    select: { role: { select: { id: true, name: true, isSystem: true } } },
    orderBy: { role: { name: 'asc' } },
  },
} satisfies Prisma.UserSelect;

type UserRecord = Prisma.UserGetPayload<{ select: typeof userSelect }>;

/**
 * Users administration. Users are never deleted, only deactivated.
 *  - an admin cannot deactivate themselves nor remove the Admin role from themselves
 *  - at least one active user keeps the Admin role
 *  - deactivating a user or resetting their password revokes their refresh tokens
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async list(query: ListUsersQueryDto): Promise<Paginated<AdminUserListItem>> {
    const where: Prisma.UserWhereInput = {
      ...(query.status === 'active' ? { isActive: true } : {}),
      ...(query.status === 'inactive' ? { isActive: false } : {}),
      ...(query.search
        ? {
            OR: [
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: userSelect,
        orderBy: [{ fullName: 'asc' }, { email: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map(toDetail), total, page: query.page, pageSize: query.pageSize };
  }

  roleOptions(): Promise<AdminRoleOption[]> {
    return this.prisma.role.findMany({
      select: { id: true, name: true, isSystem: true, description: true },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
  }

  async get(id: string): Promise<AdminUserDetail> {
    return toDetail(await this.find(id));
  }

  async create(dto: CreateUserDto, actor: RequestUser): Promise<AdminCreateUserResponse> {
    await this.assertEmailFree(dto.email);
    await this.loadRoles(dto.roleIds);
    const passwordHash = await argon2.hash(dto.password);
    const created = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email: dto.email,
          fullName: dto.fullName,
          passwordHash,
          roles: { create: dto.roleIds.map((roleId) => ({ roleId })) },
        },
        select: userSelect,
      });
      await audit(tx, actor, 'create', 'User', u.id, null, snapshot(u));
      return u;
    });
    // After the commit: a failed e-mail must not undo the creation.
    const welcomeEmail =
      dto.sendWelcomeEmail === false
        ? 'skipped'
        : await this.sendWelcomeEmail(created, dto.password, actor);
    return { ...toDetail(created), welcomeEmail };
  }

  /** E-mails the login and password to a new user, and audits it (never the password). */
  private async sendWelcomeEmail(
    user: UserRecord,
    password: string,
    actor: RequestUser,
  ): Promise<WelcomeEmailStatus> {
    if (!this.mail.enabled) return 'not_configured';
    const company = await this.prisma.companySettings.findUnique({
      where: { id: 1 },
      select: { name: true },
    });
    const result = await this.mail.sendWelcome({
      fullName: user.fullName,
      email: user.email,
      password,
      companyName: company?.name ?? '',
      loginUrl: `${this.mail.appUrl}/login`,
    });
    await audit(this.prisma, actor, 'welcome_email', 'User', user.id, null, {
      to: user.email,
      sent: result.ok,
      ...(result.ok ? {} : { error: result.error.slice(0, 300) }),
    }).catch(() => undefined);
    return result.ok ? 'sent' : 'failed';
  }

  async update(id: string, dto: UpdateUserDto, actor: RequestUser): Promise<AdminUserDetail> {
    const existing = await this.find(id);
    if (dto.email !== undefined && dto.email !== existing.email) {
      await this.assertEmailFree(dto.email, id);
    }
    if (dto.roleIds !== undefined) {
      const roles = await this.loadRoles(dto.roleIds);
      const losesAdmin = hasAdminRole(existing) && !roles.some(isFullAccessRole);
      if (losesAdmin) {
        assertCanRemoveAdmin(actor, id);
        if (existing.isActive) await this.assertAnotherActiveAdmin(id);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.roleIds !== undefined) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({
          data: dto.roleIds.map((roleId) => ({ userId: id, roleId })),
        });
      }
      const u = await tx.user.update({
        where: { id },
        data: { email: dto.email, fullName: dto.fullName },
        select: userSelect,
      });
      const before = snapshot(existing);
      const after = snapshot(u);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        await audit(tx, actor, 'update', 'User', id, before, after);
      }
      return u;
    });
    return toDetail(updated);
  }

  async deactivate(id: string, actor: RequestUser): Promise<AdminUserDetail> {
    assertCanDeactivate(actor, id);
    const existing = await this.find(id);
    if (!existing.isActive) return toDetail(existing);
    if (hasAdminRole(existing)) await this.assertAnotherActiveAdmin(id);

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: { isActive: false },
        select: userSelect,
      });
      await revokeSessions(tx, id);
      await audit(tx, actor, 'deactivate', 'User', id, { isActive: true }, { isActive: false });
      return u;
    });
    return toDetail(updated);
  }

  async activate(id: string, actor: RequestUser): Promise<AdminUserDetail> {
    const existing = await this.find(id);
    if (existing.isActive) return toDetail(existing);
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({ where: { id }, data: { isActive: true }, select: userSelect });
      await audit(tx, actor, 'activate', 'User', id, { isActive: false }, { isActive: true });
      return u;
    });
    return toDetail(updated);
  }

  /** Sets a new password and signs the user out everywhere. */
  async resetPassword(id: string, dto: ResetPasswordDto, actor: RequestUser): Promise<void> {
    await this.find(id);
    const passwordHash = await argon2.hash(dto.password);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { passwordHash } });
      const revoked = await revokeSessions(tx, id);
      // Never log the password or its hash.
      await audit(tx, actor, 'reset_password', 'User', id, null, {
        passwordChanged: true,
        sessionsRevoked: revoked,
      });
    });
  }

  private async find(id: string): Promise<UserRecord> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: userSelect });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private async assertEmailFree(email: string, exceptId?: string) {
    const clash = await this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw adminError('EMAIL_TAKEN', `A user with the email "${email}" already exists`);
  }

  private async loadRoles(roleIds: string[]) {
    const roles = await this.prisma.role.findMany({
      where: { id: { in: roleIds } },
      select: { id: true, name: true, isSystem: true },
    });
    if (roles.length !== roleIds.length) {
      throw adminError('ROLE_NOT_FOUND', 'One or more roles do not exist');
    }
    return roles;
  }

  /** At least one other active user must keep the Admin role. */
  private async assertAnotherActiveAdmin(exceptUserId: string) {
    const others = await this.prisma.user.count({
      where: {
        id: { not: exceptUserId },
        isActive: true,
        roles: { some: { role: { name: ADMIN_ROLE_NAME, isSystem: true } } },
      },
    });
    if (others === 0) {
      throw adminError('LAST_ADMIN', 'This is the last active administrator: keep at least one');
    }
  }
}

// ── Rules (exported for the unit tests) ────────────────────────────────────

export function assertCanDeactivate(actor: RequestUser, targetId: string) {
  if (actor.id === targetId) {
    throw adminError('SELF_DEACTIVATE', 'You cannot deactivate your own account');
  }
}

export function assertCanRemoveAdmin(actor: RequestUser, targetId: string) {
  if (actor.id === targetId) {
    throw adminError('SELF_REMOVE_ADMIN', `You cannot remove the ${ADMIN_ROLE_NAME} role from yourself`);
  }
}

function hasAdminRole(user: UserRecord): boolean {
  return user.roles.some((r) => isFullAccessRole(r.role));
}

async function revokeSessions(tx: Prisma.TransactionClient, userId: string): Promise<number> {
  const { count } = await tx.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

function toDetail(u: UserRecord): AdminUserDetail {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    roles: u.roles.map((r) => r.role),
  };
}

function snapshot(u: UserRecord) {
  return {
    email: u.email,
    fullName: u.fullName,
    isActive: u.isActive,
    roles: u.roles.map((r) => r.role.name).sort(),
  };
}
