import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { REPORT_GRANULARITIES, type ReportGranularity } from '@erp/shared';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Query of every report (and of its Excel export). Range checks: resolvePeriod(). */
export class ReportQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Inclusive, default: first day of this month' })
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30', description: 'Inclusive, default: today' })
  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ enum: REPORT_GRANULARITIES, default: 'day' })
  @IsOptional()
  @IsIn(REPORT_GRANULARITIES)
  granularity?: ReportGranularity;

  @ApiPropertyOptional({ minimum: 1, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], description: 'Excel exports: language of the headers' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}
