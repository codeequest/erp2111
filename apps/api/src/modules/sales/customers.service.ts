import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Customer, Prisma } from '@prisma/client';
import type { CustomerDetail, CustomerPage, CustomerRow } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { AuditService } from '../../core/audit/audit.service';
import { SettingsService } from '../../core/settings/settings.service';
import { availableCredit, customerFinancials, CustomerFinancials } from './customer-financials';
import { CreateCustomerDto, CustomerQueryDto, UpdateCustomerDto } from './dto/sales.dto';
import { SalesOrdersService } from './sales-orders.service';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly orders: SalesOrdersService,
    private readonly settings: SettingsService,
  ) {}

  async findAll(q: CustomerQueryDto): Promise<CustomerPage> {
    const where: Prisma.CustomerWhereInput = {};
    if (q.status !== 'all') where.isActive = q.status === 'active';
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
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const [fin, company] = await Promise.all([
      customerFinancials(
        this.prisma,
        rows.map((r) => r.id),
      ),
      this.settings.companyRecord(),
    ]);
    return {
      currency: company.currency,
      items: rows.map((c) => toRow(c, fin.get(c.id)!)),
      total,
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  async findOne(id: string, user: RequestUser): Promise<CustomerDetail> {
    const c = await this.getOrThrow(id);
    const [fin, recent] = await Promise.all([
      customerFinancials(this.prisma, [id]),
      this.orders.findAll({ customerId: id, page: 1, pageSize: 10 }, user),
    ]);
    return {
      ...toRow(c, fin.get(id)!),
      currency: recent.currency,
      address: c.address,
      notes: c.notes,
      createdAt: c.createdAt.toISOString(),
      recentOrders: recent.items,
    };
  }

  async create(dto: CreateCustomerDto, user: RequestUser): Promise<CustomerDetail> {
    if (dto.code) await this.assertCodeFree(dto.code);
    // A generated code can collide with one typed by a concurrent user: retry.
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const code = dto.code ?? (await nextCustomerCode(tx));
          const c = await tx.customer.create({
            data: {
              code,
              name: dto.name,
              email: dto.email ?? null,
              phone: dto.phone ?? null,
              address: dto.address ?? null,
              taxId: dto.taxId ?? null,
              paymentTermDays: dto.paymentTermDays ?? 0,
              creditLimit: dto.creditLimit ?? null,
              notes: dto.notes ?? null,
            },
          });
          await this.audit.log(user, 'Customer', 'create', null, snapshot(c), {
            entityId: c.id,
            tx,
          });
          return c;
        });
        return this.findOne(created.id, user);
      } catch (e) {
        if (isUniqueViolation(e) && !dto.code && attempt < 5) continue;
        if (isUniqueViolation(e))
          throw new ConflictException('A customer with this code already exists');
        throw e;
      }
    }
  }

  async update(id: string, dto: UpdateCustomerDto, user: RequestUser): Promise<CustomerDetail> {
    const existing = await this.getOrThrow(id);
    if (dto.code && dto.code.toUpperCase() !== existing.code.toUpperCase()) {
      await this.assertCodeFree(dto.code, id);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const c = await tx.customer.update({
          where: { id },
          data: {
            code: dto.code,
            name: dto.name,
            email: dto.email,
            phone: dto.phone,
            address: dto.address,
            taxId: dto.taxId,
            paymentTermDays: dto.paymentTermDays,
            creditLimit: dto.creditLimit,
            notes: dto.notes,
            isActive: dto.isActive,
          },
        });
        const action =
          dto.isActive === false && existing.isActive
            ? 'deactivate'
            : dto.isActive === true && !existing.isActive
              ? 'activate'
              : 'update';
        await this.audit.log(user, 'Customer', action, snapshot(existing), snapshot(c), {
          entityId: id,
          tx,
        });
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('A customer with this code already exists');
      throw e;
    }
    return this.findOne(id, user);
  }

  private async getOrThrow(id: string) {
    const c = await this.prisma.customer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Customer not found');
    return c;
  }

  private async assertCodeFree(code: string, exceptId?: string) {
    const clash = await this.prisma.customer.findFirst({
      where: {
        code: { equals: code, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (clash)
      throw new ConflictException(`The code "${clash.code}" is already used by ${clash.name}`);
  }
}

/** C00001, C00002… one above the highest generated code. */
async function nextCustomerCode(tx: Prisma.TransactionClient): Promise<string> {
  const rows = await tx.$queryRaw<{ n: number | null }[]>`
    SELECT MAX(CAST(SUBSTRING(code FROM 2) AS INTEGER)) AS n
    FROM customers WHERE code ~ '^C[0-9]{5,9}$'`;
  return `C${String((rows[0]?.n ?? 0) + 1).padStart(5, '0')}`;
}

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

function toRow(c: Customer, f: CustomerFinancials): CustomerRow {
  const avail = availableCredit(c.creditLimit, f);
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    email: c.email,
    phone: c.phone,
    taxId: c.taxId,
    paymentTermDays: c.paymentTermDays,
    creditLimit: c.creditLimit?.toFixed(2) ?? null,
    isActive: c.isActive,
    balance: f.balance.toFixed(2),
    openOrders: f.openOrders.toFixed(2),
    availableCredit: avail?.toFixed(2) ?? null,
  };
}

function snapshot(c: Customer) {
  return {
    code: c.code,
    name: c.name,
    email: c.email,
    phone: c.phone,
    address: c.address,
    taxId: c.taxId,
    paymentTermDays: c.paymentTermDays,
    creditLimit: c.creditLimit?.toFixed(2) ?? null,
    notes: c.notes,
    isActive: c.isActive,
  };
}
