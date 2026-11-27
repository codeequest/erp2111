import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';
import {
  PAYMENT_DIRECTIONS,
  PAYMENT_METHODS,
  PAYMENT_METHODS_ACCEPTED,
  PAYMENT_PARTNER_TYPES,
  PAYMENT_SORT_FIELDS,
  type PaymentDirection,
  type PaymentMethod,
  type PaymentPartnerType,
  type PaymentSortField,
} from '@erp/shared';
import { isCalendarDate } from './payment-rules';

/** Positive amount, 2 decimals max (zero is refused). */
const AMOUNT = /^(?!0+(\.0+)?$)\d{1,14}(\.\d{1,2})?$/;
/** A real calendar day YYYY-MM-DD (the regex alone let "2026-02-30" or "2026-13-45" through). */
const IsCalendarDate = (field: string) =>
  ValidateBy({
    name: 'isCalendarDate',
    validator: {
      validate: (v: unknown) => isCalendarDate(v),
      defaultMessage: () => `${field} must be a valid date YYYY-MM-DD`,
    },
  });

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const toAmountString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim().replace(',', '.') : value;

export class PaymentAllocationDto {
  @ApiProperty({ format: 'uuid', description: 'Invoice (IN) or bill (OUT)' })
  @IsUUID()
  documentId: string;

  @ApiProperty({ example: '100.00' })
  @Transform(toAmountString)
  @Matches(AMOUNT, { message: 'allocation amount must be greater than 0 with at most 2 decimals' })
  amount: string;
}

export class CreatePaymentDto {
  @ApiProperty({ enum: PAYMENT_DIRECTIONS })
  @IsIn(PAYMENT_DIRECTIONS)
  direction: PaymentDirection;

  @ApiProperty({ format: 'uuid', description: 'Customer (IN) or supplier (OUT)' })
  @IsUUID()
  partnerId: string;

  @ApiProperty({ enum: PAYMENT_METHODS_ACCEPTED, description: 'Cash (on site) or bank transfer' })
  @IsIn(PAYMENT_METHODS_ACCEPTED, { message: 'method must be CASH or BANK_TRANSFER' })
  method: PaymentMethod;

  @ApiProperty({ example: '250.00' })
  @Transform(toAmountString)
  @Matches(AMOUNT, { message: 'amount must be greater than 0 with at most 2 decimals' })
  amount: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @IsCalendarDate('paidAt')
  paidAt?: string;

  @ApiPropertyOptional({ description: 'Cheque number, bank reference…' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string | null;

  @ApiPropertyOptional()
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiPropertyOptional({ type: [PaymentAllocationDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations?: PaymentAllocationDto[];
}

export class ListPaymentsQueryDto {
  @ApiPropertyOptional({ enum: PAYMENT_DIRECTIONS })
  @IsOptional()
  @IsIn(PAYMENT_DIRECTIONS)
  direction?: PaymentDirection;

  @ApiPropertyOptional({ enum: PAYMENT_METHODS })
  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  method?: PaymentMethod;

  @ApiPropertyOptional({ format: 'uuid', description: 'Customer or supplier id' })
  @IsOptional()
  @IsUUID()
  partnerId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsCalendarDate('dateFrom')
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsCalendarDate('dateTo')
  dateTo?: string;

  @ApiPropertyOptional({ description: 'Number, reference, partner name / code' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: PAYMENT_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(PAYMENT_SORT_FIELDS)
  sort: PaymentSortField = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], description: 'Export only: column language' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}

export class PartnerQueryDto {
  @ApiProperty({ enum: PAYMENT_PARTNER_TYPES })
  @IsIn(PAYMENT_PARTNER_TYPES)
  partnerType: PaymentPartnerType;

  @ApiPropertyOptional()
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;
}

export class OpenDocumentsQueryDto {
  @ApiProperty({ enum: PAYMENT_PARTNER_TYPES })
  @IsIn(PAYMENT_PARTNER_TYPES)
  partnerType: PaymentPartnerType;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  partnerId: string;
}

export class StatementQueryDto extends OpenDocumentsQueryDto {
  @ApiPropertyOptional({ example: '2026-01-01', description: 'Default: 1 January of dateTo’s year' })
  @IsOptional()
  @IsCalendarDate('dateFrom')
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Default: today' })
  @IsOptional()
  @IsCalendarDate('dateTo')
  dateTo?: string;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}

export class AgingQueryDto {
  @ApiProperty({ enum: PAYMENT_PARTNER_TYPES })
  @IsIn(PAYMENT_PARTNER_TYPES)
  partnerType: PaymentPartnerType;

  @ApiPropertyOptional({ example: '2026-11-24', description: 'Default: today' })
  @IsOptional()
  @IsCalendarDate('asOf')
  asOf?: string;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}
