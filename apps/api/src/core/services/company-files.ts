import { join } from 'node:path';

/** Where the company logo is stored. Override the root with UPLOAD_DIR. */
export function companyLogoDir() {
  return join(process.env.UPLOAD_DIR ?? join(process.cwd(), 'uploads'), 'company');
}

/** Stored logo names are random: <uuid>.<ext>. PNG / JPEG only (pdfkit cannot embed WebP). */
export const LOGO_FILE_PATTERN = /^[0-9a-f-]{36}\.(jpg|png)$/;

export function companyLogoUrl(file: string | null): string | null {
  return file ? `/api/v1/settings/company/logo/${file}` : null;
}
