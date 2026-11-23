import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Matches, Max, Min, ValidateIf } from 'class-validator';
import { SEQUENCE_PADDING_MAX, SEQUENCE_PADDING_MIN, SEQUENCE_PREFIX_PATTERN } from '@erp/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpdateSequenceDto {
  @ApiPropertyOptional({ example: 'INV' })
  @ValidateIf((o) => o.prefix !== undefined)
  @Transform(trim)
  @Matches(SEQUENCE_PREFIX_PATTERN, {
    message: 'prefix must be 1-12 characters: letters, digits, "_" or "/"',
  })
  prefix?: string;

  @ApiPropertyOptional({ example: 5, minimum: SEQUENCE_PADDING_MIN, maximum: SEQUENCE_PADDING_MAX })
  @ValidateIf((o) => o.padding !== undefined)
  @IsInt()
  @Min(SEQUENCE_PADDING_MIN)
  @Max(SEQUENCE_PADDING_MAX)
  padding?: number;

  @ApiPropertyOptional()
  @ValidateIf((o) => o.includeYear !== undefined)
  @IsBoolean()
  includeYear?: boolean;
}

export class SequenceListQueryDto {
  @ApiPropertyOptional({ example: 2026 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;
}
