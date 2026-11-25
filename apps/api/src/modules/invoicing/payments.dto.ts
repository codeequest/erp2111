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
  ValidateNested,
} from 'class-validator';
import {
  PAYMENT_DIRECTIONS,
  PAYMENT_METHODS,
  PAYMENT_PARTNER_TYPES,
  PAYMENT_SORT_FIELDS,
  type PaymentDirection,
  type PaymentMethod,
  type PaymentPartnerType,
  type PaymentSortField,
} from '@erp/shared';

/** Positive amount, 2 decimals max (zero is refused). */
const AMOUNT = /^(?!0+(\.0+)?$)\d{1,14}(\.\d{1,2})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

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

  @ApiProperty({ enum: PAYMENT_METHODS })
  @IsIn(PAYMENT_METHODS)
  method: PaymentMethod;

  @ApiProperty({ example: '250.00' })
  @Transform(toAmountString)
  @Matches(AMOUNT, { message: 'amount must be greater than 0 with at most 2 decimals' })
  amount: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'paidAt must be YYYY-MM-DD' })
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
  @Matches(DATE, { message: 'dateFrom must be YYYY-MM-DD' })
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DATE, { message: 'dateTo must be YYYY-MM-DD' })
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
  @Matches(DATE, { message: 'dateFrom must be YYYY-MM-DD' })
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Default: today' })
  @IsOptional()
  @Matches(DATE, { message: 'dateTo must be YYYY-MM-DD' })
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
  @Matches(DATE, { message: 'asOf must be YYYY-MM-DD' })
  asOf?: string;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}
