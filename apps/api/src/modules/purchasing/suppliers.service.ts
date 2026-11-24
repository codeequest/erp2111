import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Supplier } from '@prisma/client';
import type { Paginated, SupplierDetail, SupplierListItem } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { RequestUser } from '../../common/types/request-user';
import { CreateSupplierDto, ListSuppliersQueryDto, UpdateSupplierDto } from './dto/purchasing.dto';
import { nextSupplierCode, SUPPLIER_CODE_PREFIX } from './po-rules';
import { PO_LIST_INCLUDE, toPoListItem } from './purchase-orders.mapper';

/** Serialises automatic supplier codes. */
const SUPPLIER_CODE_LOCK = 4_106_001;

/** Bills that still count in the supplier's balance. */
export const OPEN_BILL_STATUSES = ['POSTED', 'PARTIALLY_PAID'] as const;

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: ListSuppliersQueryDto): Promise<Paginated<SupplierListItem>> {
    const where: Prisma.SupplierWhereInput = {};
    const status = q.status ?? 'active';
    if (status !== 'all') where.isActive = status === 'active';
    if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [
        { code: contains },
        { name: contains },
        { email: contains },
        { phone: contains },
        { taxId: contains },
      ];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supplier.findMany({
        where,
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.supplier.count({ where }),
    ]);
    return { items: rows.map(toSupplierListItem), total, page: q.page, pageSize: q.pageSize };
  }

  async get(id: string): Promise<SupplierDetail> {
    const s = await this.prisma.supplier.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Supplier not found');
    const [bills, orderCount, orders] = await Promise.all([
      this.prisma.invoice.aggregate({
        where: { supplierId: id, type: 'SUPPLIER_BILL', status: { in: [...OPEN_BILL_STATUSES] } },
        _sum: { total: true, amountPaid: true },
        _count: { _all: true },
      }),
      this.prisma.purchaseOrder.count({ where: { supplierId: id } }),
      this.prisma.purchaseOrder.findMany({
        where: { supplierId: id },
        orderBy: [{ orderDate: 'desc' }, { createdAt: 'desc' }],
        take: 10,
        include: PO_LIST_INCLUDE,
      }),
    ]);
    const balance = balanceDue(bills._sum.total, bills._sum.amountPaid);
    return {
      ...toSupplierListItem(s),
      address: s.address,
      notes: s.notes,
      balanceDue: balance.toFixed(2),
      openBillCount: bills._count._all,
      orderCount,
      recentOrders: orders.map(toPoListItem),
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async create(dto: CreateSupplierDto, user: RequestUser): Promise<SupplierDetail> {
    const created = await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        let code = dto.code ?? null;
        if (!code) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SUPPLIER_CODE_LOCK})`;
          const existing = await tx.supplier.findMany({
            where: { code: { startsWith: SUPPLIER_CODE_PREFIX } },
            select: { code: true },
          });
          code = nextSupplierCode(existing.map((e) => e.code));
        }
        const s = await tx.supplier.create({
          data: {
            code,
            name: dto.name,
            email: dto.email ?? null,
            phone: dto.phone ?? null,
            address: dto.address ?? null,
            taxId: dto.taxId ?? null,
            paymentTermDays: dto.paymentTermDays ?? 0,
            notes: dto.notes ?? null,
            isActive: dto.isActive ?? true,
          },
        });
        await this.audit.log(user, 'Supplier', 'create', null, supplierSnapshot(s), {
          entityId: s.id,
          tx,
        });
        return s;
      }),
    );
    return this.get(created.id);
  }

  async update(id: string, dto: UpdateSupplierDto, user: RequestUser): Promise<SupplierDetail> {
    await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        const before = await tx.supplier.findUnique({ where: { id } });
        if (!before) throw new NotFoundException('Supplier not found');
        const data: Prisma.SupplierUpdateInput = {};
        // An empty code in a PATCH keeps the current one.
        if (dto.code) data.code = dto.code;
        if (dto.name !== undefined) data.name = dto.name;
        if (dto.email !== undefined) data.email = dto.email;
        if (dto.phone !== undefined) data.phone = dto.phone;
        if (dto.address !== undefined) data.address = dto.address;
        if (dto.taxId !== undefined) data.taxId = dto.taxId;
        if (dto.paymentTermDays !== undefined) data.paymentTermDays = dto.paymentTermDays;
        if (dto.notes !== undefined) data.notes = dto.notes;
        if (dto.isActive !== undefined) data.isActive = dto.isActive;
        const after = await tx.supplier.update({ where: { id }, data });
        const action =
          dto.isActive !== undefined && dto.isActive !== before.isActive && Object.keys(data).length === 1
            ? dto.isActive
              ? 'activate'
              : 'deactivate'
            : 'update';
        await this.audit.log(user, 'Supplier', action, supplierSnapshot(before), supplierSnapshot(after), {
          entityId: id,
          tx,
        });
      }),
    );
    return this.get(id);
  }

  setActive(id: string, isActive: boolean, user: RequestUser): Promise<SupplierDetail> {
    return this.update(id, { isActive }, user);
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('This supplier code is already used');
      }
      throw e;
    }
  }
}

/** total - amountPaid of the open bills, never negative. */
export function balanceDue(
  total: Prisma.Decimal | null | undefined,
  paid: Prisma.Decimal | null | undefined,
): Prisma.Decimal {
  const due = new Prisma.Decimal(total ?? 0).sub(new Prisma.Decimal(paid ?? 0));
  return due.lt(0) ? new Prisma.Decimal(0) : due;
}

export function toSupplierListItem(s: Supplier): SupplierListItem {
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    email: s.email,
    phone: s.phone,
    taxId: s.taxId,
    paymentTermDays: s.paymentTermDays,
    isActive: s.isActive,
  };
}

function supplierSnapshot(s: Supplier): Prisma.InputJsonObject {
  return {
    code: s.code,
    name: s.name,
    email: s.email,
    phone: s.phone,
    address: s.address,
    taxId: s.taxId,
    paymentTermDays: s.paymentTermDays,
    notes: s.notes,
    isActive: s.isActive,
  };
}
