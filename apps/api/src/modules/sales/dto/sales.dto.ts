import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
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
  SALES_ORDER_STATUSES,
  type CustomerStatusFilter,
  type SalesOrderStatusCode,
} from '@erp/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const trimOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

/** Up to 14 digits and 2 decimals, ≥ 0 (DECIMAL(18,2)). */
const AMOUNT = /^\d{1,14}(\.\d{1,2})?$/;
/** Quantity > 0 with up to 4 decimals (DECIMAL(18,4)). */
const QTY = /^(?!0+(\.0+)?$)\d{1,12}(\.\d{1,4})?$/;
/** Unit price ≥ 0 with up to 4 decimals. */
const PRICE = /^\d{1,12}(\.\d{1,4})?$/;
/** Percentage 0–100 with up to 2 decimals. */
const PCT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

class PageQuery {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 25, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 25;
}

// ── Customers ────────────────────────────────────────────────────────────────

export class CustomerQueryDto extends PageQuery {
  @ApiPropertyOptional({ description: 'Matches code, name, e-mail, phone or tax ID' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'all'], default: 'active' })
  @IsOptional()
  @IsIn(['active', 'inactive', 'all'])
  status: CustomerStatusFilter = 'active';
}

class CustomerFields {
  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxId?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 365, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermDays?: number;

  @ApiPropertyOptional({ nullable: true, example: '5000.00', description: 'null = no limit' })
  @Transform(trimOrNull)
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(AMOUNT, { message: 'creditLimit must be an amount ≥ 0 with at most 2 decimals' })
  creditLimit?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class CreateCustomerDto extends CustomerFields {
  @ApiPropertyOptional({ example: 'C00042', description: 'Blank = generated' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/, {
    message: 'code must be 1–30 letters, digits, dots, dashes or underscores',
  })
  code?: string;

  @ApiProperty({ example: 'Société Générale de Distribution' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;
}

export class UpdateCustomerDto extends CustomerFields {
  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/, {
    message: 'code must be 1–30 letters, digits, dots, dashes or underscores',
  })
  code?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// ── Quotations and orders ───────────────────────────────────────────────────

export class SalesOrderQueryDto extends PageQuery {
  @ApiPropertyOptional({ description: 'Matches the number, quotation number or customer' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated statuses, e.g. CONFIRMED,PARTIALLY_DELIVERED',
    example: 'QUOTATION',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',').filter(Boolean) : value,
  )
  @IsOptional()
  @IsArray()
  @IsIn(SALES_ORDER_STATUSES, { each: true })
  status?: SalesOrderStatusCode[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class SalesLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiProperty({ format: 'uuid', description: 'Base unit or a sale pack unit' })
  @IsUUID()
  unitId: string;

  @ApiProperty({ example: '2' })
  @Transform(trim)
  @Matches(QTY, { message: 'quantity must be greater than 0 with at most 4 decimals' })
  quantity: string;

  @ApiProperty({ example: '12.5000', description: 'Price of one unit, excluding tax' })
  @Transform(trim)
  @Matches(PRICE, { message: 'unitPrice must be ≥ 0 with at most 4 decimals' })
  unitPrice: string;

  @ApiPropertyOptional({ example: '5', default: '0' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(PCT, { message: 'discountPct must be between 0 and 100 with at most 2 decimals' })
  discountPct?: string;

  @ApiPropertyOptional({ example: '19', description: 'Defaults to the product tax rate' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @Matches(PCT, { message: 'taxRate must be between 0 and 100 with at most 2 decimals' })
  taxRate?: string;
}

export class SalesOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId: string;

  @ApiProperty({ format: 'uuid', description: 'Warehouse the goods ship from' })
  @IsUUID()
  warehouseId: string;

  @ApiPropertyOptional({ example: '2026-11-29' })
  @IsOptional()
  @IsISO8601({ strict: true })
  orderDate?: string;

  @ApiPropertyOptional({ example: '2026-12-29', nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsISO8601({ strict: true })
  validUntil?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ type: [SalesLineDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one line' })
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesLineDto)
  lines: SalesLineDto[];
}

export class ConfirmOrderDto {
  @ApiPropertyOptional({ description: 'Confirm above the credit limit (sales.credit.override)' })
  @IsOptional()
  @IsBoolean()
  overrideCredit?: boolean;
}

export class CancelOrderDto {
  @ApiProperty({ example: 'Customer changed their mind' })
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Give a reason (at least 3 characters)' })
  @MaxLength(500)
  reason: string;
}

export class ProductOptionsQueryDto {
  @ApiPropertyOptional({ description: 'SKU, barcode or name' })
  @Transform(trimOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiProperty({ format: 'uuid', description: 'Stock is shown for this warehouse' })
  @IsUUID()
  warehouseId: string;
}
