import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Warehouse } from '@prisma/client';
import type { RefWarehouse } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { audit } from '../../common/audit';
import { CreateWarehouseDto, UpdateWarehouseDto } from './dto/reference.dto';

/** Serialises default-warehouse changes (the partial unique index allows only one). */
const DEFAULT_LOCK_KEY = 4_104_001;

/**
 * Why a warehouse cannot be deactivated, or null when it can.
 * The default warehouse must stay active, and a warehouse holding stock
 * must be emptied (transfer or adjustment) first.
 */
export function deactivationError(
  w: Pick<Warehouse, 'isDefault'>,
  stockedProductCount: number,
): string | null {
  if (w.isDefault) {
    return 'The default warehouse cannot be deactivated; make another warehouse the default first';
  }
  if (stockedProductCount > 0) {
    return `This warehouse still holds stock for ${stockedProductCount} product(s); move or adjust it to zero first`;
  }
  return null;
}

@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(includeInactive: boolean): Promise<RefWarehouse[]> {
    const rows = await this.prisma.warehouse.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ isDefault: 'desc' }, { code: 'asc' }],
    });
    const counts = await this.stockedCounts(rows.map((r) => r.id));
    return rows.map((r) => toRow(r, counts.get(r.id) ?? 0));
  }

  async get(id: string): Promise<RefWarehouse> {
    const w = await this.getOrThrow(id);
    return toRow(w, (await this.stockedCounts([id])).get(id) ?? 0);
  }

  async create(dto: CreateWarehouseDto, user: RequestUser): Promise<RefWarehouse> {
    await this.assertCodeFree(dto.code);
    const created = await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        await lockDefault(tx);
        const hasDefault = (await tx.warehouse.count({ where: { isDefault: true } })) > 0;
        const makeDefault = dto.isDefault === true || !hasDefault;
        if (makeDefault) await clearDefault(tx, user);
        const w = await tx.warehouse.create({
          data: {
            code: dto.code,
            name: dto.name,
            address: dto.address ?? null,
            isDefault: makeDefault,
          },
        });
        await audit(tx, user, 'create', 'Warehouse', w.id, null, snapshot(w));
        return w;
      }),
    );
    return toRow(created, 0);
  }

  async update(id: string, dto: UpdateWarehouseDto, user: RequestUser): Promise<RefWarehouse> {
    const existing = await this.getOrThrow(id);
    if (dto.code && dto.code !== existing.code) await this.assertCodeFree(dto.code, id);

    await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await tx.warehouse.findUniqueOrThrow({ where: { id } });
        if (dto.isActive === false && current.isActive) {
          const stocked = (await this.stockedCounts([id], tx)).get(id) ?? 0;
          const err = deactivationError(current, stocked);
          if (err) throw new ConflictException(err);
        }
        const before = snapshot(current);
        const w = await tx.warehouse.update({
          where: { id },
          data: {
            code: dto.code ?? current.code,
            name: dto.name ?? current.name,
            address: dto.address !== undefined ? dto.address : current.address,
            isActive: dto.isActive ?? current.isActive,
          },
        });
        const after = snapshot(w);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          const action =
            before.isActive === after.isActive
              ? 'update'
              : after.isActive
                ? 'activate'
                : 'deactivate';
          await audit(tx, user, action, 'Warehouse', id, before, after);
        }
      }),
    );
    return this.get(id);
  }

  /** Makes this warehouse the only default one, in a single transaction. */
  async setDefault(id: string, user: RequestUser): Promise<RefWarehouse> {
    await this.getOrThrow(id);
    await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        await lockDefault(tx);
        const w = await tx.warehouse.findUniqueOrThrow({ where: { id } });
        if (w.isDefault) return;
        if (!w.isActive) {
          throw new ConflictException(
            'An inactive warehouse cannot be the default; activate it first',
          );
        }
        await clearDefault(tx, user, id);
        await tx.warehouse.update({ where: { id }, data: { isDefault: true } });
        await audit(
          tx,
          user,
          'set-default',
          'Warehouse',
          id,
          { isDefault: false },
          { isDefault: true },
        );
      }),
    );
    return this.get(id);
  }

  private async stockedCounts(
    ids: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const groups = await db.stockBalance.groupBy({
      by: ['warehouseId'],
      where: { warehouseId: { in: ids }, quantity: { not: 0 } },
      _count: { _all: true },
    });
    return new Map(groups.map((g) => [g.warehouseId, g._count._all]));
  }

  private async assertCodeFree(code: string, exceptId?: string) {
    const clash = await this.prisma.warehouse.findUnique({ where: { code } });
    if (clash && clash.id !== exceptId) {
      throw new ConflictException(`Warehouse code "${code}" already exists (${clash.name})`);
    }
  }

  private async getOrThrow(id: string) {
    const w = await this.prisma.warehouse.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('Warehouse not found');
    return w;
  }

  /** Turns a unique-index race (code or default) into a clean 409. */
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('Another change was saved at the same time; please retry');
      }
      throw e;
    }
  }
}

/** Transaction-scoped lock: two default changes never interleave. */
async function lockDefault(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${DEFAULT_LOCK_KEY}::bigint)`;
}

/** Clears the current default (except `keepId`), auditing the change. */
async function clearDefault(tx: Prisma.TransactionClient, user: RequestUser, keepId?: string) {
  const previous = await tx.warehouse.findMany({
    where: { isDefault: true, ...(keepId ? { id: { not: keepId } } : {}) },
    select: { id: true },
  });
  if (!previous.length) return;
  await tx.warehouse.updateMany({
    where: { id: { in: previous.map((p) => p.id) } },
    data: { isDefault: false },
  });
  for (const p of previous) {
    await audit(
      tx,
      user,
      'unset-default',
      'Warehouse',
      p.id,
      { isDefault: true },
      { isDefault: false },
    );
  }
}

function toRow(w: Warehouse, stockedProductCount: number): RefWarehouse {
  return {
    id: w.id,
    code: w.code,
    name: w.name,
    address: w.address,
    isActive: w.isActive,
    isDefault: w.isDefault,
    stockedProductCount,
    createdAt: w.createdAt.toISOString(),
  };
}

function snapshot(w: Warehouse) {
  return {
    code: w.code,
    name: w.name,
    address: w.address,
    isActive: w.isActive,
    isDefault: w.isDefault,
  };
}
