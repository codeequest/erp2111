import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  CUSTOMER_STATUS_FILTERS,
  SALES_ORDER_KINDS,
  SALES_ORDER_SORT_FIELDS,
  SALES_ORDER_STATUSES,
  type CustomerStatusFilter,
  type SalesOrderKind,
  type SalesOrderSortField,
  type SalesOrderStatus,
} from '@erp/shared';

/** Non-negative decimal with up to 4 decimals, sent as a string. */
const DECIMAL4 = /^\d{1,14}(\.\d{1,4})?$/;
const DECIMAL2 = /^\d{1,16}(\.\d{1,2})?$/;
const PERCENT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toNumberString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value;

// ── Customers ───────────────────────────────────────────────────────────────

export class CreateCustomerDto {
  @ApiProperty({ example: 'C-0001' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(32)
  @Matches(/^[A-Za-z0-9._-]+$/, { message: 'code may only contain letters, digits, ".", "_" and "-"' })
  code: string;

  @ApiProperty({ example: 'Acme SARL' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  taxId?: string | null;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  paymentTermDays?: number;

  @ApiPropertyOptional({ nullable: true, example: '5000.00', description: 'null = no limit' })
  @Transform(({ value }) => (value === '' || value === null ? null : toNumberString({ value })))
  @IsOptional()
  @ValidateIf((o) => o.creditLimit !== null)
  @Matches(DECIMAL2, { message: 'creditLimit must be a non-negative amount with at most 2 decimals' })
  creditLimit?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}

export class ListCustomersQueryDto {
  @ApiPropertyOptional()
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: CUSTOMER_STATUS_FILTERS, default: 'active' })
  @IsOptional()
  @IsIn(CUSTOMER_STATUS_FILTERS)
  status: CustomerStatusFilter = 'active';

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
}

// ── Quotations / orders ─────────────────────────────────────────────────────

export class QuotationLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Default: the base unit' })
  @IsOptional()
  @IsUUID()
  unitId?: string;

  @ApiProperty({ example: '2' })
  @Transform(toNumberString)
  @Matches(DECIMAL4, { message: 'quantity must be a positive number with at most 4 decimals' })
  quantity: string;

  @ApiPropertyOptional({ example: '12.50', description: 'Default: sale price x unit factor' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(DECIMAL4, { message: 'unitPrice must be a non-negative number with at most 4 decimals' })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '5', description: '0–100' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(PERCENT, { message: 'discountPct must be between 0 and 100 (2 decimals)' })
  discountPct?: string;
}

export class CreateQuotationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ example: '2026-11-23' })
  @IsOptional()
  @Matches(DATE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate?: string;

  @ApiPropertyOptional({ example: '2026-12-23', nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @Matches(DATE, { message: 'validUntil must be YYYY-MM-DD' })
  validUntil?: string | null;

  @ApiPropertyOptional({ enum: ['PERCENT', 'AMOUNT'], nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsIn(['PERCENT', 'AMOUNT'])
  discountType?: 'PERCENT' | 'AMOUNT' | null;

  @ApiPropertyOptional({ example: '0' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(DECIMAL4, { message: 'discountValue must be a non-negative number with at most 4 decimals' })
  discountValue?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ type: [QuotationLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => QuotationLineDto)
  lines: QuotationLineDto[];
}

export class UpdateQuotationDto extends PartialType(CreateQuotationDto) {}

export class ConfirmOrderDto {
  @ApiPropertyOptional({ description: 'Confirm above the credit limit (needs sales.credit.override)' })
  @IsOptional()
  @IsBoolean()
  override?: boolean;
}

export class ListOrdersQueryDto {
  @ApiPropertyOptional({ enum: SALES_ORDER_KINDS })
  @IsOptional()
  @IsIn(SALES_ORDER_KINDS)
  kind?: SalesOrderKind;

  @ApiPropertyOptional({ enum: SALES_ORDER_STATUSES })
  @IsOptional()
  @IsIn(SALES_ORDER_STATUSES)
  status?: SalesOrderStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Number, quotation number or customer name / code' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: SALES_ORDER_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(SALES_ORDER_SORT_FIELDS)
  sort: SalesOrderSortField = 'createdAt';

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
}

export class ProductOptionsQueryDto {
  @ApiPropertyOptional({ description: 'Name, SKU or barcode' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class PdfQueryDto {
  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}
