import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Num = Prisma.Decimal | string | number;

/** 1 fromUnit = factor x toUnit */
export interface ConversionRule {
  id?: string;
  fromUnitId: string;
  toUnitId: string;
  factor: Num;
}

export interface ConvertOutcome {
  result: Prisma.Decimal;
  via: 'identity' | 'direct' | 'inverse';
}

/** Results keep 6 decimals, the precision of UnitConversion.factor. */
const RESULT_DECIMALS = 6;

/**
 * Converts `qty` from one unit to another using a direct (from -> to) or
 * inverse (to -> from) conversion. Returns null when neither exists.
 */
export function convert(
  qty: Num,
  fromUnitId: string,
  toUnitId: string,
  rules: ConversionRule[],
): ConvertOutcome | null {
  const q = new Prisma.Decimal(qty);
  if (fromUnitId === toUnitId) return { result: q, via: 'identity' };
  const direct = rules.find((r) => r.fromUnitId === fromUnitId && r.toUnitId === toUnitId);
  if (direct) {
    return {
      result: q.mul(direct.factor).toDecimalPlaces(RESULT_DECIMALS, Prisma.Decimal.ROUND_HALF_UP),
      via: 'direct',
    };
  }
  const inverse = rules.find((r) => r.fromUnitId === toUnitId && r.toUnitId === fromUnitId);
  if (inverse) {
    return {
      result: q.div(inverse.factor).toDecimalPlaces(RESULT_DECIMALS, Prisma.Decimal.ROUND_HALF_UP),
      via: 'inverse',
    };
  }
  return null;
}

export type ConversionRuleError = 'factor' | 'same-unit' | 'duplicate' | 'inverse-duplicate';

/**
 * Checks a new or edited conversion against the existing ones.
 * `exceptId` is the conversion being edited (ignored in the duplicate checks).
 */
export function conversionRuleError(
  candidate: ConversionRule,
  existing: ConversionRule[],
  exceptId?: string,
): ConversionRuleError | null {
  let factor: Prisma.Decimal;
  try {
    factor = new Prisma.Decimal(candidate.factor);
  } catch {
    return 'factor';
  }
  if (!factor.isFinite() || factor.lte(0)) return 'factor';
  if (candidate.fromUnitId === candidate.toUnitId) return 'same-unit';
  const others = existing.filter((r) => !exceptId || r.id !== exceptId);
  if (others.some((r) => r.fromUnitId === candidate.fromUnitId && r.toUnitId === candidate.toUnitId))
    return 'duplicate';
  if (others.some((r) => r.fromUnitId === candidate.toUnitId && r.toUnitId === candidate.fromUnitId))
    return 'inverse-duplicate';
  return null;
}

export const CONVERSION_ERROR_MESSAGES: Record<ConversionRuleError, string> = {
  factor: 'factor must be greater than 0',
  'same-unit': 'A unit cannot be converted to itself',
  duplicate: 'A conversion between these two units already exists',
  'inverse-duplicate':
    'The inverse conversion already exists; it is used in both directions',
};

export function parseDecimalParam(v: string, field = 'qty'): Prisma.Decimal {
  try {
    const d = new Prisma.Decimal(v);
    if (d.isFinite()) return d;
  } catch {
    /* fall through */
  }
  throw new BadRequestException(`${field} must be a number`);
}
