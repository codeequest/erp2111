import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
import { BILL_STATUSES, type BillStatus } from '@erp/shared';

const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;
const DECIMAL_MESSAGE = '$property must be a non-negative number with at most 4 decimals';
const PERCENT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const PERCENT_MESSAGE = '$property must be a percentage between 0 and 100 (2 decimals)';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_MESSAGE = '$property must be a date YYYY-MM-DD';

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const numToString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value;
const optionalNum = ({ value }: { value: unknown }) =>
  value === '' || value === null ? undefined : numToString({ value });
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);
const emptyToNull = ({ value }: { value: unknown }) => (value === '' ? null : value);

export class BillLineDto {
  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @IsUUID()
  purchaseOrderLineId?: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @IsUUID()
  productId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ example: '5' })
  @Transform(numToString)
  @IsString()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  quantity: string;

  @ApiPropertyOptional({ example: '9.5' })
  @Transform(optionalNum)
  @IsOptional()
  @Matches(DECIMAL, { message: DECIMAL_MESSAGE })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '0' })
  @Transform(optionalNum)
  @IsOptional()
  @Matches(PERCENT, { message: PERCENT_MESSAGE })
  discountPct?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @IsUUID()
  taxRateId?: string | null;
}

export class CreateBillDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @Transform(emptyToNull)
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: "Supplier's own bill number" })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierRef?: string | null;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @Matches(DATE_ONLY, { message: DATE_MESSAGE })
  issueDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ type: [BillLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BillLineDto)
  lines: BillLineDto[];
}

export class UpdateBillDto extends PartialType(CreateBillDto) {}

export class ListBillsQueryDto {
  @ApiPropertyOptional({ enum: BILL_STATUSES })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(BILL_STATUSES)
  status?: BillStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUUID()
  purchaseOrderId?: string;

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

  @ApiPropertyOptional({ description: 'Bill number, supplier reference or supplier name' })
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

export class BillProductSearchQueryDto {
  @ApiPropertyOptional({ description: 'Name, SKU or barcode' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;
}
