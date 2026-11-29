import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { RefConvertResult, RefUnitConversion } from '@erp/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RequestUser } from '../../common/types/request-user';
import { audit } from '../../common/audit';
import {
  CONVERSION_ERROR_MESSAGES,
  ConversionRuleError,
  conversionRuleError,
  convert,
  parseDecimalParam,
} from './unit-conversion';
import {
  ConvertQueryDto,
  CreateUnitConversionDto,
  UpdateUnitConversionDto,
} from './dto/reference.dto';

const unitSelect = { select: { id: true, code: true, name: true } } as const;
const include = { fromUnit: unitSelect, toUnit: unitSelect } as const;

type ConversionWithUnits = Prisma.UnitConversionGetPayload<{ include: typeof include }>;

/** Generic unit conversions (1 BOX = 12 PCS). Each pair is stored once and used both ways. */
@Injectable()
export class UnitConversionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<RefUnitConversion[]> {
    const rows = await this.prisma.unitConversion.findMany({ include });
    return rows
      .map(toRow)
      .sort(
        (a, b) =>
          a.fromUnit.code.localeCompare(b.fromUnit.code) ||
          a.toUnit.code.localeCompare(b.toUnit.code),
      );
  }

  async create(dto: CreateUnitConversionDto, user: RequestUser): Promise<RefUnitConversion> {
    await this.assertUnitsExist(dto.fromUnitId, dto.toUnitId);
    const created = await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        await this.assertRules(tx, dto);
        const c = await tx.unitConversion.create({
          data: {
            fromUnitId: dto.fromUnitId,
            toUnitId: dto.toUnitId,
            factor: new Prisma.Decimal(dto.factor),
          },
          include,
        });
        await audit(tx, user, 'create', 'UnitConversion', c.id, null, snapshot(c));
        return c;
      }),
    );
    return toRow(created);
  }

  async update(
    id: string,
    dto: UpdateUnitConversionDto,
    user: RequestUser,
  ): Promise<RefUnitConversion> {
    const existing = await this.getOrThrow(id);
    const next = {
      fromUnitId: dto.fromUnitId ?? existing.fromUnitId,
      toUnitId: dto.toUnitId ?? existing.toUnitId,
      factor: dto.factor ?? existing.factor.toString(),
    };
    if (dto.fromUnitId || dto.toUnitId) await this.assertUnitsExist(next.fromUnitId, next.toUnitId);
    const updated = await this.run(() =>
      this.prisma.$transaction(async (tx) => {
        await this.assertRules(tx, next, id);
        const c = await tx.unitConversion.update({
          where: { id },
          data: { ...next, factor: new Prisma.Decimal(next.factor) },
          include,
        });
        const before = snapshot(existing);
        const after = snapshot(c);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          await audit(tx, user, 'update', 'UnitConversion', id, before, after);
        }
        return c;
      }),
    );
    return toRow(updated);
  }

  async remove(id: string, user: RequestUser): Promise<void> {
    const existing = await this.getOrThrow(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.unitConversion.delete({ where: { id } });
      await audit(tx, user, 'delete', 'UnitConversion', id, snapshot(existing), null);
    });
  }

  async convert(q: ConvertQueryDto): Promise<RefConvertResult> {
    const qty = parseDecimalParam(q.qty);
    if (q.fromUnitId !== q.toUnitId) await this.assertUnitsExist(q.fromUnitId, q.toUnitId);
    const rules = await this.prisma.unitConversion.findMany({
      where: {
        OR: [
          { fromUnitId: q.fromUnitId, toUnitId: q.toUnitId },
          { fromUnitId: q.toUnitId, toUnitId: q.fromUnitId },
        ],
      },
    });
    const out = convert(qty, q.fromUnitId, q.toUnitId, rules);
    if (!out) {
      throw new UnprocessableEntityException('No conversion is defined between these two units');
    }
    return {
      qty: qty.toString(),
      fromUnitId: q.fromUnitId,
      toUnitId: q.toUnitId,
      result: out.result.toString(),
      via: out.via,
    };
  }

  private async assertRules(
    tx: Prisma.TransactionClient,
    candidate: { fromUnitId: string; toUnitId: string; factor: string },
    exceptId?: string,
  ) {
    const existing = await tx.unitConversion.findMany({
      where: {
        OR: [
          { fromUnitId: candidate.fromUnitId, toUnitId: candidate.toUnitId },
          { fromUnitId: candidate.toUnitId, toUnitId: candidate.fromUnitId },
        ],
      },
    });
    const err = conversionRuleError(candidate, existing, exceptId);
    if (err) throw ruleException(err);
  }

  private async assertUnitsExist(fromUnitId: string, toUnitId: string) {
    if (fromUnitId === toUnitId) throw ruleException('same-unit');
    const found = await this.prisma.unit.count({ where: { id: { in: [fromUnitId, toUnitId] } } });
    if (found !== 2) throw new BadRequestException('Unknown unit');
  }

  private async getOrThrow(id: string): Promise<ConversionWithUnits> {
    const c = await this.prisma.unitConversion.findUnique({ where: { id }, include });
    if (!c) throw new NotFoundException('Unit conversion not found');
    return c;
  }

  /** A concurrent insert of the same pair hits the unique index: answer 409. */
  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException(CONVERSION_ERROR_MESSAGES.duplicate);
      }
      throw e;
    }
  }
}

export function ruleException(err: ConversionRuleError) {
  const message = CONVERSION_ERROR_MESSAGES[err];
  return err === 'duplicate' || err === 'inverse-duplicate'
    ? new ConflictException(message)
    : new BadRequestException(message);
}

function toRow(c: ConversionWithUnits): RefUnitConversion {
  return { id: c.id, fromUnit: c.fromUnit, toUnit: c.toUnit, factor: c.factor.toString() };
}

function snapshot(c: ConversionWithUnits) {
  return {
    fromUnit: c.fromUnit.code,
    toUnit: c.toUnit.code,
    factor: c.factor.toString(),
  };
}
