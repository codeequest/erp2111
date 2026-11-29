import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';
import {
  BULK_PRICE_ROUNDING,
  BULK_PRICE_TARGETS,
  BULK_PRODUCT_ACTIONS,
  type BulkPriceRounding,
  type BulkPriceTarget,
  type BulkProductAction,
} from '@erp/shared';

export const MAX_BULK = 500;

export class BulkProductDto {
  @ApiProperty({ type: [String], format: 'uuid', maxItems: MAX_BULK })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK)
  @IsUUID('all', { each: true })
  ids: string[];

  @ApiProperty({ enum: BULK_PRODUCT_ACTIONS })
  @IsIn(BULK_PRODUCT_ACTIONS)
  action: BulkProductAction;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'setCategory; null removes it',
  })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({ example: '5', description: 'adjustPrice: -90 to 1000 percent' })
  @IsOptional()
  @Matches(/^-?\d{1,4}(\.\d{1,2})?$/, { message: 'percent must be a number like 5 or -10' })
  @Transform(({ value }) => (typeof value === 'number' ? String(value) : value))
  percent?: string;
}

export class ImportQueryDto {
  @ApiPropertyOptional({ description: 'true = preview only, nothing is written', default: true })
  @Transform(({ value }) => !(value === false || value === 'false' || value === '0'))
  @IsOptional()
  @IsBoolean()
  dryRun: boolean = true;
}

export class BulkPriceDto {
  @ApiProperty({ enum: ['category', 'selection'] })
  @IsIn(['category', 'selection'])
  scope: 'category' | 'selection';

  @ApiPropertyOptional({ format: 'uuid', description: 'scope = category' })
  @ValidateIf((o: BulkPriceDto) => o.scope === 'category')
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ default: false, description: 'scope = category' })
  @IsOptional()
  @IsBoolean()
  includeSubcategories?: boolean;

  @ApiPropertyOptional({ default: false, description: 'scope = category' })
  @IsOptional()
  @IsBoolean()
  includeInactive?: boolean;

  @ApiPropertyOptional({ type: [String], format: 'uuid', maxItems: MAX_BULK })
  @ValidateIf((o: BulkPriceDto) => o.scope === 'selection')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK)
  @IsUUID('all', { each: true })
  ids?: string[];

  @ApiProperty({ example: '5', description: '-90 to 1000 percent' })
  @Transform(({ value }) => (typeof value === 'number' ? String(value) : value))
  @Matches(/^-?\d{1,4}(\.\d{1,2})?$/, { message: 'percent must be a number like 5 or -10' })
  percent: string;

  @ApiPropertyOptional({ enum: BULK_PRICE_TARGETS, default: 'sale' })
  @IsOptional()
  @IsIn(BULK_PRICE_TARGETS)
  target: BulkPriceTarget = 'sale';

  @ApiPropertyOptional({ enum: BULK_PRICE_ROUNDING, default: '0.01' })
  @IsOptional()
  @IsIn(BULK_PRICE_ROUNDING)
  rounding: BulkPriceRounding = '0.01';

  @ApiPropertyOptional({ default: false, description: 'true = preview only' })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
