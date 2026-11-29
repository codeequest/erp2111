import { Prisma } from '@prisma/client';
import { RequestUser } from './types/request-user';

/** Anything that can write an AuditLog row: the Prisma client or a transaction. */
export type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

export interface AuditEntry {
  /** null for actions done by the system (seed, scheduled jobs) */
  user: Pick<RequestUser, 'id'> | null;
  entity: string;
  entityId?: string | null;
  action: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

/**
 * Turns a snapshot into plain JSON: Decimal → string, Date → ISO string,
 * BigInt → string, undefined fields dropped. Returns null for "nothing".
 */
export function toAuditJson(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null;
  const json = JSON.stringify(value, (_key, v: unknown) =>
    typeof v === 'bigint' ? v.toString() : v,
  );
  return json === undefined ? null : (JSON.parse(json) as Prisma.InputJsonValue);
}

/**
 * Writes one AuditLog row with the given client. Pass the transaction client
 * when the change is made in a transaction, so the row commits (or rolls back)
 * with it.
 *
 * Returns false and writes nothing for an "update" whose before and after are
 * identical — saving a form without changes is not an event.
 */
export async function writeAuditLog(db: AuditWriter, entry: AuditEntry): Promise<boolean> {
  const before = toAuditJson(entry.before);
  const after = toAuditJson(entry.after);
  if (before !== null && after !== null && JSON.stringify(before) === JSON.stringify(after)) {
    return false;
  }
  await db.auditLog.create({
    data: {
      userId: entry.user?.id ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      before: before ?? Prisma.DbNull,
      after: after ?? Prisma.DbNull,
      ip: entry.ip ?? null,
    },
  });
  return true;
}

/**
 * Writes an AuditLog row inside the caller's transaction.
 * Kept for existing callers; new code can inject AuditService and call log().
 */
export async function audit(
  tx: Prisma.TransactionClient,
  user: RequestUser,
  action: string,
  entity: string,
  entityId: string,
  before: Prisma.InputJsonObject | null,
  after: Prisma.InputJsonObject | null,
) {
  await writeAuditLog(tx, { user, action, entity, entityId, before, after });
}
