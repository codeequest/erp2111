import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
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
} from 'class-validator';
import { SEQUENCE_PADDING_MAX, SEQUENCE_PADDING_MIN, SEQUENCE_PREFIX_PATTERN } from '@erp/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Optional text: blank means "clear it" (null). */
const trimOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class UpdateCompanyDto {
  @ApiPropertyOptional({ example: 'Codequest Trading' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({ nullable: true, example: 'Codequest Trading SARL' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  legalName?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '1234567/A/M/000' })
  @Transform(trimOrNull)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Several lines allowed' })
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
  phone?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimOrNull)
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsEmail()
  @MaxLength(200)
  email?: string | null;

  @ApiPropertyOptional({ example: 'TND', description: 'ISO 4217 code' })
  @Transform(upper)
  @IsOptional()
  @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO 4217 code, e.g. TND' })
  currency?: string;

  @ApiPropertyOptional({ nullable: true, format: 'uuid', description: 'null = no default' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID()
  defaultTaxRateId?: string | null;
}

export class UpdateSequenceDto {
  @ApiPropertyOptional({ example: 'INV' })
  @Transform(upper)
  @IsOptional()
  @Matches(SEQUENCE_PREFIX_PATTERN, {
    message:
      'prefix must be 1–15 letters, digits or dashes, and start and end with a letter or digit',
  })
  prefix?: string;

  @ApiPropertyOptional({
    example: 5,
    minimum: SEQUENCE_PADDING_MIN,
    maximum: SEQUENCE_PADDING_MAX,
    description: 'Digits of the number part: 5 → 00042',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(SEQUENCE_PADDING_MIN)
  @Max(SEQUENCE_PADDING_MAX)
  padding?: number;
}
