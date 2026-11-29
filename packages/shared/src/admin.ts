/** Administration: company settings, tax rates, document numbering, audit log. */
import type { Paginated, TaxRateRow } from './products';

// ── Company settings ─────────────────────────────────────────────────────────

export interface CompanySettingsDto {
  name: string;
  legalName: string | null;
  taxId: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  /** Served by the API, e.g. /api/v1/settings/logo/<uuid>.png; null when no logo */
  logoUrl: string | null;
  /** ISO 4217 code, e.g. TND */
  currency: string;
  defaultTaxRateId: string | null;
  allowNegativeStock: boolean;
  updatedAt: string;
}

export interface CompanySettingsInput {
  name?: string;
  legalName?: string | null;
  taxId?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  currency?: string;
  defaultTaxRateId?: string | null;
}

/** Logo constraints (PDF generation supports PNG and JPEG only). */
export const LOGO_MAX_BYTES = 1024 * 1024;

// ── Tax rates ────────────────────────────────────────────────────────────────

export interface TaxRateSettingRow extends TaxRateRow {
  isDefault: boolean;
  productCount: number;
}

// ── Document numbering ───────────────────────────────────────────────────────

export const DOCUMENT_TYPES = [
  'PURCHASE_ORDER',
  'GOODS_RECEIPT',
  'QUOTATION',
  'SALES_ORDER',
  'DELIVERY',
  'CUSTOMER_RETURN',
  'CUSTOMER_INVOICE',
  'CUSTOMER_CREDIT_NOTE',
  'SUPPLIER_BILL',
  'SUPPLIER_CREDIT_NOTE',
  'PAYMENT_IN',
  'PAYMENT_OUT',
  'STOCK_ADJUSTMENT',
  'STOCK_TRANSFER',
] as const;
export type DocumentTypeCode = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentTypeCode, string> = {
  PURCHASE_ORDER: 'Purchase order',
  GOODS_RECEIPT: 'Goods receipt',
  QUOTATION: 'Quotation',
  SALES_ORDER: 'Sales order',
  DELIVERY: 'Delivery note',
  CUSTOMER_RETURN: 'Customer return',
  CUSTOMER_INVOICE: 'Customer invoice',
  CUSTOMER_CREDIT_NOTE: 'Customer credit note',
  SUPPLIER_BILL: 'Supplier bill',
  SUPPLIER_CREDIT_NOTE: 'Supplier credit note',
  PAYMENT_IN: 'Payment received',
  PAYMENT_OUT: 'Payment made',
  STOCK_ADJUSTMENT: 'Stock adjustment',
  STOCK_TRANSFER: 'Stock transfer',
};

export const SEQUENCE_PADDING_MIN = 1;
export const SEQUENCE_PADDING_MAX = 10;
/** Letters, digits and dashes; starts and ends with a letter or digit. */
export const SEQUENCE_PREFIX_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,13}[A-Za-z0-9])?$/;

/**
 * The one place that formats a document number, e.g. INV-2026-00042.
 * The year keeps numbers unique, because every sequence restarts at 1 each year.
 */
export function formatDocumentNumber(
  prefix: string,
  year: number,
  number: number,
  padding: number,
): string {
  return `${prefix}-${year}-${String(number).padStart(padding, '0')}`;
}

export interface DocumentSequenceRow {
  id: string;
  docType: DocumentTypeCode;
  label: string;
  year: number;
  prefix: string;
  padding: number;
  nextNumber: number;
  /** What the next document will be numbered, e.g. INV-2026-00042 */
  preview: string;
}

export interface DocumentSequenceInput {
  prefix?: string;
  padding?: number;
}

// ── Audit log ────────────────────────────────────────────────────────────────

export interface AuditLogRow {
  /** BigInt in the database, sent as a string */
  id: string;
  createdAt: string;
  user: { id: string; fullName: string; email: string } | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
}

export type AuditLogPage = Paginated<AuditLogRow>;

/** Values for the filter dropdowns: only what actually appears in the log. */
export interface AuditLogFilters {
  entities: string[];
  actions: string[];
  users: { id: string; fullName: string; email: string }[];
}
