import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuditLogFilters, AuditLogPage, AuditLogRow } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { writeAuditLog } from '../../common/audit';
import { AuditLogQueryDto } from './dto/audit-log.dto';

export interface AuditLogOptions {
  entityId?: string | null;
  /** Pass the transaction the change is made in, so the row commits with it. */
  tx?: Prisma.TransactionClient;
  ip?: string | null;
}

/**
 * The audit trail. Inject it anywhere (AuditModule is global):
 *
 *   await this.audit.log(user, 'Invoice', 'post', before, after, { entityId: inv.id, tx });
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records who did what to which record. `before` / `after` are snapshots
   * (null for a create / a delete). An "update" with identical snapshots is
   * skipped; the return value says whether a row was written.
   */
  log(
    user: Pick<RequestUser, 'id'> | null,
    entity: string,
    action: string,
    before: unknown,
    after: unknown,
    options: AuditLogOptions = {},
  ): Promise<boolean> {
    return writeAuditLog(options.tx ?? this.prisma, {
      user,
      entity,
      action,
      before,
      after,
      entityId: options.entityId,
      ip: options.ip,
    });
  }

  async search(q: AuditLogQueryDto): Promise<AuditLogPage> {
    const where: Prisma.AuditLogWhereInput = {
      userId: q.userId,
      entity: q.entity,
      entityId: q.entityId,
      action: q.action,
      createdAt: q.from || q.to ? { gte: q.from, lt: q.to } : undefined,
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { user: { select: { id: true, fullName: true, email: true } } },
      }),
    ]);
    return {
      items: rows.map((r): AuditLogRow => ({
        id: r.id.toString(),
        createdAt: r.createdAt.toISOString(),
        user: r.user,
        action: r.action,
        entity: r.entity,
        entityId: r.entityId,
        before: r.before,
        after: r.after,
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async filters(): Promise<AuditLogFilters> {
    const [entities, actions, userIds] = await Promise.all([
      this.prisma.auditLog.findMany({
        distinct: ['entity'],
        select: { entity: true },
        orderBy: { entity: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        distinct: ['userId'],
        select: { userId: true },
        where: { userId: { not: null } },
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds.map((u) => u.userId!) } },
      select: { id: true, fullName: true, email: true },
      orderBy: { fullName: 'asc' },
    });
    return {
      entities: entities.map((e) => e.entity),
      actions: actions.map((a) => a.action),
      users,
    };
  }
}
