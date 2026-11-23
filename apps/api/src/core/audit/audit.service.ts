/**
 * AuditService — injectable everywhere (provided by the @Global CoreServicesModule).
 *
 *   log(user, entity, action, before, after, opts?: { entityId?, tx?, ip? }): Promise<void>
 *     Writes one AuditLog row. Pass `opts.tx` to write inside your transaction (recommended:
 *     the log is then rolled back with the change). `user` may be null for system actions.
 *     before / after: plain JSON snapshots (Decimal -> string, Date -> ISO) or null.
 *
 *   search(query): Promise<AuditLogPage>      GET /audit-logs
 *   filters(): Promise<AuditLogFilters>       GET /audit-logs/filters
 *
 * The older helper `audit(tx, user, action, entity, entityId, before, after)` in
 * common/audit.ts still works and writes the same rows.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuditLogFilters, AuditLogItem, AuditLogPage } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { AuditLogQueryDto } from './audit.dto';

export interface AuditLogOptions {
  entityId?: string;
  tx?: Prisma.TransactionClient;
  ip?: string;
}

type Snapshot = Prisma.InputJsonValue | null | undefined;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    user: Pick<RequestUser, 'id'> | null,
    entity: string,
    action: string,
    before: Snapshot,
    after: Snapshot,
    opts: AuditLogOptions = {},
  ): Promise<void> {
    const db = opts.tx ?? this.prisma;
    await db.auditLog.create({
      data: {
        userId: user?.id ?? null,
        entity,
        action,
        entityId: opts.entityId ?? null,
        before: before ?? Prisma.DbNull,
        after: after ?? Prisma.DbNull,
        ip: opts.ip ?? null,
      },
    });
  }

  async search(q: AuditLogQueryDto): Promise<AuditLogPage> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 25;
    const where = buildAuditWhere(q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { user: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    const items: AuditLogItem[] = rows.map((r) => ({
      id: r.id.toString(),
      createdAt: r.createdAt.toISOString(),
      user: r.user,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      ip: r.ip,
    }));
    return { items, total, page, pageSize };
  }

  async filters(): Promise<AuditLogFilters> {
    const [entities, actions, userIds] = await Promise.all([
      this.prisma.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
      this.prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
      this.prisma.auditLog.findMany({
        distinct: ['userId'],
        where: { userId: { not: null } },
        select: { userId: true },
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds.map((u) => u.userId!) } },
      select: { id: true, fullName: true, email: true },
      orderBy: { fullName: 'asc' },
    });
    return {
      users,
      entities: entities.map((e) => e.entity),
      actions: actions.map((a) => a.action),
    };
  }
}

/** Exported for tests. */
export function buildAuditWhere(q: AuditLogQueryDto): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  if (q.userId) where.userId = q.userId;
  if (q.entity) where.entity = q.entity;
  if (q.entityId) where.entityId = q.entityId;
  if (q.action) where.action = q.action;
  if (q.from || q.to) {
    const range: Prisma.DateTimeFilter = {};
    if (q.from) range.gte = parseBound(q.from, false);
    if (q.to) {
      // A date-only "to" includes the whole day.
      if (DATE_ONLY.test(q.to)) range.lt = parseBound(q.to, true);
      else range.lte = parseBound(q.to, false);
    }
    where.createdAt = range;
  }
  return where;
}

function parseBound(v: string, nextDay: boolean): Date {
  if (!DATE_ONLY.test(v)) return new Date(v);
  const d = new Date(`${v}T00:00:00.000Z`);
  if (nextDay) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
