import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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
  STOCK_ADJUSTMENT_MODES,
  STOCK_MOVE_TYPES,
  type StockAdjustmentMode,
  type StockMoveTypeCode,
} from '@erp/shared';

const trimToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? undefined : t;
};
const bool = ({ value }: { value: unknown }) => value === true || value === 'true' || value === '1';
const numToString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value;

export const MAX_STOCK_LINES = 200;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SIGNED_QTY = /^-?\d{1,14}(\.\d{1,4})?$/;
const QTY = /^\d{1,14}(\.\d{1,4})?$/;

class PageDto {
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

export class StockLevelQueryDto extends PageDto {
  @ApiPropertyOptional({ description: 'Name, SKU or barcode' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ description: 'quantity <= minStock (minStock > 0)' })
  @Transform(bool)
  @IsOptional()
  @IsBoolean()
  lowStock?: boolean;

  @ApiPropertyOptional({ description: 'Also list zero quantities' })
  @Transform(bool)
  @IsOptional()
  @IsBoolean()
  includeZero?: boolean;
}

export class StockMoveQueryDto extends PageDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: STOCK_MOVE_TYPES })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsIn(STOCK_MOVE_TYPES)
  type?: StockMoveTypeCode;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @Transform(trimToUndefined)
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(trimToUndefined)
  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ description: 'Contains, case-insensitive' })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;
}

export class StockAdjustmentLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiProperty({ example: '12', description: 'counted: >= 0 ; difference: signed, non-zero' })
  @Transform(numToString)
  @Matches(SIGNED_QTY, { message: 'quantity must be a number with up to 4 decimals' })
  quantity: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class StockAdjustmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId: string;

  @ApiProperty({ enum: STOCK_ADJUSTMENT_MODES })
  @IsIn(STOCK_ADJUSTMENT_MODES)
  mode: StockAdjustmentMode;

  @ApiProperty({ minLength: 3, maxLength: 200, example: 'Annual count' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, { message: 'reason is required (at least 3 characters)' })
  @MaxLength(200)
  reason: string;

  @ApiProperty({ type: [StockAdjustmentLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_STOCK_LINES)
  @ValidateNested({ each: true })
  @Type(() => StockAdjustmentLineDto)
  lines: StockAdjustmentLineDto[];
}

export class StockTransferLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId: string;

  @ApiProperty({ example: '5' })
  @Transform(numToString)
  @Matches(QTY, { message: 'quantity must be a positive number with up to 4 decimals' })
  quantity: string;
}

export class StockTransferDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  fromWarehouseId: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toWarehouseId: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @Transform(trimToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;

  @ApiProperty({ type: [StockTransferLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_STOCK_LINES)
  @ValidateNested({ each: true })
  @Type(() => StockTransferLineDto)
  lines: StockTransferLineDto[];
}

export class StockOpeningQueryDto {
  @ApiPropertyOptional({ description: 'true = preview only, nothing is written', default: true })
  @Transform(({ value }) => !(value === false || value === 'false' || value === '0'))
  @IsOptional()
  @IsBoolean()
  dryRun: boolean = true;
}
