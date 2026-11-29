import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Customer, Prisma } from '@prisma/client';
import type { CustomerDetail, CustomerListItem, Paginated } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { RequestUser } from '../../common/types/request-user';
import { CreateCustomerDto, ListCustomersQueryDto, UpdateCustomerDto } from './dto/sales.dto';

type Db = Prisma.TransactionClient | PrismaService;
const ZERO = new Prisma.Decimal(0);
const OPEN_INVOICE = ['POSTED', 'PARTIALLY_PAID'] as const;

/**
 * Amount each customer still owes: open customer invoices (POSTED / PARTIALLY_PAID,
 * total - amount paid) minus open credit notes. 0 when there is none.
 */
export async function customerBalances(db: Db, customerIds: string[]): Promise<Map<string, Prisma.Decimal>> {
  const map = new Map<string, Prisma.Decimal>(customerIds.map((id) => [id, ZERO]));
  if (!customerIds.length) return map;
  const rows = await db.invoice.groupBy({
    by: ['customerId', 'type'],
    where: {
      customerId: { in: customerIds },
      type: { in: ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] },
      status: { in: [...OPEN_INVOICE] },
    },
    _sum: { total: true, amountPaid: true },
  });
  for (const r of rows) {
    if (!r.customerId) continue;
    const due = (r._sum.total ?? ZERO).sub(r._sum.amountPaid ?? ZERO);
    const cur = map.get(r.customerId) ?? ZERO;
    map.set(r.customerId, r.type === 'CUSTOMER_CREDIT_NOTE' ? cur.sub(due) : cur.add(due));
  }
  return map;
}

export function customerSnapshot(c: Customer): Prisma.InputJsonObject {
  return {
    code: c.code,
    name: c.name,
    email: c.email,
    phone: c.phone,
    address: c.address,
    taxId: c.taxId,
    paymentTermDays: c.paymentTermDays,
    creditLimit: c.creditLimit?.toString() ?? null,
    notes: c.notes,
    isActive: c.isActive,
  };
}

function toListItem(c: Customer, balance: Prisma.Decimal): CustomerListItem {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    email: c.email,
    phone: c.phone,
    taxId: c.taxId,
    paymentTermDays: c.paymentTermDays,
    creditLimit: c.creditLimit?.toFixed(2) ?? null,
    balance: balance.toFixed(2),
    isActive: c.isActive,
  };
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async findAll(q: ListCustomersQueryDto): Promise<Paginated<CustomerListItem>> {
    const where: Prisma.CustomerWhereInput = {};
    if (q.status === 'active') where.isActive = true;
    if (q.status === 'inactive') where.isActive = false;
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
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);
    const balances = await customerBalances(this.prisma, rows.map((r) => r.id));
    return {
      items: rows.map((r) => toListItem(r, balances.get(r.id) ?? ZERO)),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, db: Db = this.prisma): Promise<CustomerDetail> {
    const c = await db.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found');
    const [balances, open] = await Promise.all([
      customerBalances(db, [id]),
      db.salesOrder.aggregate({
        where: { customerId: id, status: { in: ['CONFIRMED', 'PARTIALLY_DELIVERED'] } },
        _count: { _all: true },
        _sum: { total: true },
      }),
    ]);
    const balance = balances.get(id) ?? ZERO;
    return {
      ...toListItem(c, balance),
      address: c.address,
      notes: c.notes,
      availableCredit: c.creditLimit ? c.creditLimit.sub(balance).toFixed(2) : null,
      openOrders: { count: open._count._all, total: (open._sum.total ?? ZERO).toFixed(2) },
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  async create(dto: CreateCustomerDto, user: RequestUser): Promise<CustomerDetail> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertCodeFree(tx, dto.code);
      const c = await tx.customer.create({
        data: {
          code: dto.code,
          name: dto.name,
          email: dto.email ?? null,
          phone: dto.phone ?? null,
          address: dto.address ?? null,
          taxId: dto.taxId ?? null,
          paymentTermDays: dto.paymentTermDays ?? 0,
          creditLimit: dto.creditLimit ?? null,
          notes: dto.notes ?? null,
          isActive: dto.isActive ?? true,
        },
      });
      await this.audit.log(user, 'Customer', 'create', null, customerSnapshot(c), { entityId: c.id, tx });
      return this.findOne(c.id, tx);
    });
  }

  async update(id: string, dto: UpdateCustomerDto, user: RequestUser): Promise<CustomerDetail> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.customer.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Customer not found');
      if (dto.code !== undefined && dto.code !== before.code) await this.assertCodeFree(tx, dto.code);
      const data: Prisma.CustomerUpdateInput = {};
      for (const k of ['code', 'name', 'email', 'phone', 'address', 'taxId', 'paymentTermDays', 'notes', 'isActive'] as const) {
        if (dto[k] !== undefined) (data as Record<string, unknown>)[k] = dto[k];
      }
      if (dto.creditLimit !== undefined) data.creditLimit = dto.creditLimit;
      const after = await tx.customer.update({ where: { id }, data });
      const action =
        dto.isActive === false && before.isActive
          ? 'deactivate'
          : dto.isActive === true && !before.isActive
            ? 'activate'
            : 'update';
      await this.audit.log(user, 'Customer', action, customerSnapshot(before), customerSnapshot(after), {
        entityId: id,
        tx,
      });
      return this.findOne(id, tx);
    });
  }

  private async assertCodeFree(db: Db, code: string) {
    const clash = await db.customer.findFirst({
      where: { code: { equals: code, mode: 'insensitive' } },
      select: { id: true },
    });
    if (clash) throw new ConflictException(`Customer code "${code}" is already used`);
  }
}
