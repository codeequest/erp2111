import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const FACTOR = /^\d{1,12}(\.\d{1,6})?$/;
const FACTOR_MSG = 'factor must be a positive number with at most 6 decimals';
const WH_CODE = /^[A-Z0-9_-]{1,20}$/;
const WH_CODE_MSG = 'code must be 1–20 letters, digits, - or _';

// ── Unit conversions ────────────────────────────────────────────────────────

export class CreateUnitConversionDto {
  @ApiProperty({ format: 'uuid', description: '1 of this unit…' })
  @IsUUID()
  fromUnitId: string;

  @ApiProperty({ format: 'uuid', description: '…equals factor of this unit' })
  @IsUUID()
  toUnitId: string;

  @ApiProperty({ example: '12', description: '> 0, up to 6 decimals' })
  @Transform(({ value }) => (typeof value === 'number' ? String(value) : trim({ value })))
  @IsString()
  @Matches(FACTOR, { message: FACTOR_MSG })
  factor: string;
}

export class UpdateUnitConversionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fromUnitId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  toUnitId?: string;

  @ApiPropertyOptional({ example: '12' })
  @Transform(({ value }) => (typeof value === 'number' ? String(value) : trim({ value })))
  @IsOptional()
  @IsString()
  @Matches(FACTOR, { message: FACTOR_MSG })
  factor?: string;
}

export class ConvertQueryDto {
  @ApiProperty({ example: '2' })
  @Transform(trim)
  @Matches(/^-?\d{1,14}(\.\d{1,6})?$/, { message: 'qty must be a number with at most 6 decimals' })
  qty: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  fromUnitId: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toUnitId: string;
}

// ── Warehouses ──────────────────────────────────────────────────────────────

export class CreateWarehouseDto {
  @ApiProperty({ example: 'WH2', description: 'Stored in upper case, unique' })
  @Transform(upper)
  @IsString()
  @Matches(WH_CODE, { message: WH_CODE_MSG })
  code: string;

  @ApiProperty({ example: 'Secondary warehouse' })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;

  @ApiPropertyOptional({ description: 'Make it the default warehouse' })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateWarehouseDto {
  @ApiPropertyOptional({ example: 'WH2' })
  @Transform(upper)
  @IsOptional()
  @IsString()
  @Matches(WH_CODE, { message: WH_CODE_MSG })
  code?: string;

  @ApiPropertyOptional()
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ nullable: true, description: 'Empty or null clears it' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
