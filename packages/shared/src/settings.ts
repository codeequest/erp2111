/**
 * T2 — Settings, numbering sequences, audit log, PDF. Contract shared by the API and the web app.
 * Owned by T2 (feature/admin-settings). Money and percentages are sent as strings.
 *
 * All routes are under /api/v1. Permissions in brackets. Errors use the NestJS shape
 * `{ statusCode, message, error }` (400 validation, 403 permission, 404 not found, 409 conflict).
 *
 * Company settings  [admin.settings.manage]
 *   GET    settings/company                 -> SettingsCompany
 *   PATCH  settings/company                 body SettingsCompanyUpdate (all fields optional) -> SettingsCompany
 *   POST   settings/company/logo            multipart field "file" (PNG or JPEG, max 2 MB) -> SettingsCompany
 *   DELETE settings/company/logo            -> SettingsCompany
 *   GET    settings/company/logo/:file      PUBLIC, serves the image. Use `SettingsCompany.logoUrl` as-is
 *                                           (relative to the API origin, e.g. /api/v1/settings/company/logo/<uuid>.png)
 *
 * Tax rates  [admin.settings.manage]   (TaxRateRow / TaxRateInput live in ./products)
 *   GET    settings/tax-rates               -> TaxRateRow[]  (the default one is SettingsCompany.defaultTaxRateId)
 *   POST   settings/tax-rates               body { name, rate } -> TaxRateRow
 *   PATCH  settings/tax-rates/:id           body { name?, rate?, isActive? } -> TaxRateRow
 *                                           (409 when deactivating the default rate)
 *   POST   settings/tax-rates/:id/default   -> SettingsCompany  (rate must be active; 400 otherwise)
 *
 * Numbering  [admin.settings.manage]
 *   GET    settings/sequences?year=2026     -> SettingsSequenceRow[]  one row per DocumentType for that
 *                                           year (default: current year); missing rows are created
 *                                           from the previous year's format
 *   PATCH  settings/sequences/:id           body SettingsSequenceUpdate -> SettingsSequenceRow
 *                                           (the next number itself cannot be edited: numbering stays gap-free)
 *   Live preview in the form: formatSequenceNumber(...) below, same function the API uses.
 *
 * PDF  [admin.settings.manage]
 *   GET    settings/pdf-preview             -> application/pdf (sample document with the company header,
 *                                           many lines to show the page break and "Page X / Y")
 *
 * Audit log  [admin.audit.read]
 *   GET    audit-logs?page&pageSize&userId&entity&entityId&action&from&to  -> AuditLogPage
 *          page >= 1 (default 1), pageSize 1..100 (default 25), from/to = YYYY-MM-DD (UTC days, to is inclusive)
 *          or full ISO timestamps. Newest first.
 *   GET    audit-logs/filters               -> AuditLogFilters (values that appear in the log)
 */
import type { Paginated } from './products';

// ── Company ──────────────────────────────────────────────────────────────────

export interface SettingsCompany {
  name: string;
  legalName: string | null;
  /** Relative URL of the logo image, or null. */
  logoUrl: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  /** Tax identification number printed on documents. */
  taxId: string | null;
  /** ISO 4217 code, e.g. "USD", "EUR", "DZD". */
  currency: string;
  defaultTaxRateId: string | null;
  /** Rate of the default tax rate as a percentage string, e.g. "19.00". */
  defaultTaxRate: { id: string; name: string; rate: string } | null;
  allowNegativeStock: boolean;
  updatedAt: string;
}

/** PATCH body. Send null (or "") to clear an optional text field. */
export interface SettingsCompanyUpdate {
  /** 1–200 chars */
  name?: string;
  legalName?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  taxId?: string | null;
  /** 3 uppercase letters */
  currency?: string;
  /** Must be an active tax rate; null clears it. */
  defaultTaxRateId?: string | null;
  allowNegativeStock?: boolean;
}

// ── Numbering sequences ──────────────────────────────────────────────────────

export const SETTINGS_DOCUMENT_TYPES = [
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
export type SettingsDocumentType = (typeof SETTINGS_DOCUMENT_TYPES)[number];

export interface SettingsSequenceRow {
  id: string;
  docType: SettingsDocumentType;
  year: number;
  prefix: string;
  /** Number the next document will receive. */
  nextNumber: number;
  padding: number;
  includeYear: boolean;
  /** formatSequenceNumber(prefix, year, nextNumber, padding, includeYear), e.g. "INV-2026-00042". */
  preview: string;
}

export interface SettingsSequenceUpdate {
  /** 1–12 chars: letters, digits, "_" or "/". The "-" separator is added automatically. */
  prefix?: string;
  /** 1–10 digits */
  padding?: number;
  includeYear?: boolean;
}

export const SEQUENCE_PREFIX_PATTERN = /^[A-Za-z0-9_/]{1,12}$/;
export const SEQUENCE_PADDING_MIN = 1;
export const SEQUENCE_PADDING_MAX = 10;

/** INV-00042 (includeYear false) or INV-2026-00042 (includeYear true). */
export function formatSequenceNumber(
  prefix: string,
  year: number,
  number: number,
  padding: number,
  includeYear: boolean,
): string {
  const n = String(number).padStart(padding, '0');
  return includeYear ? `${prefix}-${year}-${n}` : `${prefix}-${n}`;
}

// ── Audit log ────────────────────────────────────────────────────────────────

export interface AuditLogUserRef {
  id: string;
  fullName: string;
  email: string;
}

export interface AuditLogItem {
  /** BigInt id sent as a string. */
  id: string;
  createdAt: string;
  /** null for system actions or deleted users. */
  user: AuditLogUserRef | null;
  /** e.g. "create", "update", "confirm", "cancel", "login" */
  action: string;
  /** e.g. "Product", "TaxRate", "CompanySettings" */
  entity: string;
  entityId: string | null;
  /** JSON snapshots, shape depends on the entity. */
  before: unknown;
  after: unknown;
  ip: string | null;
}

export type AuditLogPage = Paginated<AuditLogItem>;

export interface AuditLogQuery {
  page?: number;
  pageSize?: number;
  userId?: string;
  entity?: string;
  entityId?: string;
  action?: string;
  /** YYYY-MM-DD or ISO timestamp */
  from?: string;
  /** YYYY-MM-DD (inclusive) or ISO timestamp */
  to?: string;
}

export interface AuditLogFilters {
  users: AuditLogUserRef[];
  entities: string[];
  actions: string[];
}
