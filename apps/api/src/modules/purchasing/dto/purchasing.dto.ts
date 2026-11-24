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
  ValidateNested,
} from 'class-validator';
import {
  PO_STATUSES,
  SUPPLIER_STATUS_FILTERS,
  type PoStatus,
  type SupplierStatusFilter,
} from '@erp/shared';

const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;
const DECIMAL_MESSAGE = '$property must be a non-negative number with at most 4 decimals';
const PERCENT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const PERCENT_MESSAGE = '$property must be a percentage between 0 and 100 (2 decimals)';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = '$property must be a date YYYY-MM-DD';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
/** Numbers sent as JSON numbers are accepted and turned into strings. */
const numToString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value;
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

// ── Suppliers ────────────────────────────────────────────────────────────────

export class CreateSupplierDto {
  @ApiPropertyOptional({ example: 'SUP-00001', description: 'Empty = generated' })
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const t = value.trim().toUpperCase();
    return t === '' ? null : t;
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9._-]{1,32}$/, {
    message: 'code may only contain letters, digits, ".", "_" and "-" (max 32)',
  })
  code?: string | null;

  @ApiProperty({ example: 'Atlas Distribution' })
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
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxId?: string | null;

  @ApiPropertyOptional({ example: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermDays?: number;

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

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {}

export class ListSuppliersQueryDto {
  @ApiPropertyOptional({ description: 'Code, name, e-mail, phone or tax ID' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: SUPPLIER_STATUS_FILTERS, default: 'active' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(SUPPLIER_STATUS_FILTERS)
  status?: SupplierStatusFilter;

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

// ── Purchase orders ──────────────────────────────────────────────────────────

export class PoLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Default: base unit' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  unitId?: string;

  @ApiProperty({ example: '12' })
  @Transform(numToString)
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  quantity: string;

  @ApiPropertyOptional({ example: '9.5', description: 'Default: purchasePrice x unit factor' })
  @Transform(({ value }) => (value === '' || value === null ? undefined : numToString({ value })))
  @IsOptional()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '5' })
  @Transform(({ value }) => (value === '' || value === null ? undefined : numToString({ value })))
  @IsOptional()
  @Matches(PERCENT, { message: PERCENT_MESSAGE })
  discountPct?: string;
}

export class CreatePurchaseOrderDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Default: the default warehouse' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ example: '2026-11-23' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  orderDate?: string;

  @ApiPropertyOptional({ example: '2026-12-01', nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  expectedDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ type: [PoLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PoLineDto)
  lines: PoLineDto[];
}

export class UpdatePurchaseOrderDto extends PartialType(CreatePurchaseOrderDto) {}

export class ListPurchaseOrdersQueryDto {
  @ApiPropertyOptional({ enum: PO_STATUSES })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(PO_STATUSES)
  status?: PoStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  to?: string;

  @ApiPropertyOptional({ description: 'PO number or supplier name' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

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

export class PoProductSearchQueryDto {
  @ApiPropertyOptional({ description: 'Name, SKU or barcode' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;
}

export class PoPdfQueryDto {
  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en', description: 'ar prints in French' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';

  @ApiPropertyOptional({ description: '1 = attachment instead of inline' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['0', '1', 'true', 'false'])
  download?: string;
}

export class PoSuggestionGroupDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId: string;

  @ApiPropertyOptional({ type: [String], description: 'Default: the suggested products of that supplier' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  productIds?: string[];
}

export class CreateFromSuggestionsDto {
  @ApiProperty({ type: [PoSuggestionGroupDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PoSuggestionGroupDto)
  groups: PoSuggestionGroupDto[];

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}
