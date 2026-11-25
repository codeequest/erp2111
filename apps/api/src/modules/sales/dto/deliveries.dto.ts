import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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

const DECIMAL4 = /^\d{1,14}(\.\d{1,4})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const toNumberString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : value;

export class DocLineQtyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  salesOrderLineId: string;

  @ApiProperty({ example: '2', description: 'In the order line unit; 0 skips the line' })
  @Transform(toNumberString)
  @IsString()
  @Matches(DECIMAL4, { message: 'quantity must be a non-negative number with up to 4 decimals' })
  quantity: string;
}

export class CreateDeliveryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  salesOrderId: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'deliveredAt must be YYYY-MM-DD' })
  deliveredAt?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ type: [DocLineQtyDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => DocLineQtyDto)
  lines: DocLineQtyDto[];
}

export class CreateReturnDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  salesOrderId: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'returnedAt must be YYYY-MM-DD' })
  returnedAt?: string;

  @ApiProperty({ example: 'Damaged packaging' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason: string;

  @ApiProperty({ type: [DocLineQtyDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => DocLineQtyDto)
  lines: DocLineQtyDto[];
}

export class ListDocsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  salesOrderId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @Transform(trimToNull)
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string | null;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @Transform(trimToNull)
  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string | null;

  @ApiPropertyOptional({ description: 'Document number, order number, customer name / code' })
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
