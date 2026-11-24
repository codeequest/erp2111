import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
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
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  INVOICE_SORT_FIELDS,
  INVOICE_STATUSES,
  INVOICE_TYPE_FILTERS,
  type InvoiceSortField,
  type InvoiceStatus,
  type InvoiceTypeFilter,
} from '@erp/shared';

const DECIMAL4 = /^\d{1,14}(\.\d{1,4})?$/;
const PERCENT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const trimToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
const toNumberString = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim().replace(',', '.') : value;

export class InvoiceLineDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Line of the invoice sales order' })
  @IsOptional()
  @IsUUID()
  salesOrderLineId?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  productId?: string | null;

  @ApiPropertyOptional({ description: 'Required for a free-text line' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiProperty({ example: '2' })
  @Transform(toNumberString)
  @Matches(DECIMAL4, { message: 'quantity must be a positive number with at most 4 decimals' })
  quantity: string;

  @ApiPropertyOptional({ example: '12.50' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(DECIMAL4, { message: 'unitPrice must be a non-negative number with at most 4 decimals' })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '0' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(PERCENT, { message: 'discountPct must be between 0 and 100' })
  discountPct?: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  taxRateId?: string | null;
}

export class CreateInvoiceDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  salesOrderId?: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @Matches(DATE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string | null;

  @ApiPropertyOptional({ enum: ['PERCENT', 'AMOUNT'], nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsIn(['PERCENT', 'AMOUNT'])
  discountType?: 'PERCENT' | 'AMOUNT' | null;

  @ApiPropertyOptional({ example: '0' })
  @Transform(toNumberString)
  @IsOptional()
  @Matches(DECIMAL4, { message: 'discountValue must be a non-negative number' })
  discountValue?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiPropertyOptional({ type: [InvoiceLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines?: InvoiceLineDto[];
}

export class UpdateInvoiceDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @ValidateIf((o) => o.dueDate !== null)
  @Matches(DATE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string | null;

  @ApiPropertyOptional({ enum: ['PERCENT', 'AMOUNT'], nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @ValidateIf((o) => o.discountType !== null)
  @IsIn(['PERCENT', 'AMOUNT'])
  discountType?: 'PERCENT' | 'AMOUNT' | null;

  @ApiPropertyOptional()
  @Transform(toNumberString)
  @IsOptional()
  @Matches(DECIMAL4, { message: 'discountValue must be a non-negative number' })
  discountValue?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiPropertyOptional({ type: [InvoiceLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines?: InvoiceLineDto[];
}

export class CreditNoteLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  invoiceLineId: string;

  @ApiProperty({ example: '1' })
  @Transform(toNumberString)
  @Matches(DECIMAL4, { message: 'quantity must be a positive number with at most 4 decimals' })
  quantity: string;
}

export class CreateCreditNoteDto {
  @ApiPropertyOptional({ type: [CreditNoteLineDto], description: 'Omitted: credit the whole invoice' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => CreditNoteLineDto)
  lines?: CreditNoteLineDto[];

  @ApiPropertyOptional({ example: '2026-11-24' })
  @IsOptional()
  @Matches(DATE, { message: 'issueDate must be YYYY-MM-DD' })
  issueDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

export class ListInvoicesQueryDto {
  @ApiPropertyOptional({ enum: INVOICE_TYPE_FILTERS })
  @IsOptional()
  @IsIn(INVOICE_TYPE_FILTERS)
  type?: InvoiceTypeFilter;

  @ApiPropertyOptional({ enum: INVOICE_STATUSES })
  @IsOptional()
  @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  salesOrderId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(DATE, { message: 'dateFrom must be YYYY-MM-DD' })
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DATE, { message: 'dateTo must be YYYY-MM-DD' })
  dateTo?: string;

  @ApiPropertyOptional({ description: 'Number, customer name / code, order number' })
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ enum: INVOICE_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(INVOICE_SORT_FIELDS)
  sort: InvoiceSortField = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'desc';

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

export class InvoiceSearchQueryDto {
  @ApiPropertyOptional()
  @Transform(trimToNull)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string | null;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class InvoicePdfQueryDto {
  @ApiPropertyOptional({ enum: ['en', 'fr', 'ar'], default: 'en' })
  @IsOptional()
  @IsIn(['en', 'fr', 'ar'])
  lang?: 'en' | 'fr' | 'ar';
}
