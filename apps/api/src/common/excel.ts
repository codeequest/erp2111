/**
 * Excel (.xlsx) helpers shared by every module (products, stock, reports, payments...).
 * Built on exceljs. Values are read back as strings so the callers validate them exactly like
 * CSV cells (the same regexes, the same Decimal parsing).
 *
 * ── Reading ────────────────────────────────────────────────────────────────────────────────
 *   const { headers, rows } = await readSheet(file.buffer, { sheet: 'Products', maxRows: 5000 });
 *   for (const row of rows) row.line;            // Excel row number, for error messages
 *   for (const row of rows) row.values.sale_price; // '' when the cell is empty
 *
 *   - Headers come from `headerRow` (default 1) and are normalised with `normaliseHeader`:
 *     "Sale price", "SALE_PRICE" and "Prix de vente " become "sale_price" / "prix_de_vente".
 *     Empty header cells are ignored; a repeated header gets "_2", "_3"...
 *   - Each column present in the header row is a key of `values`, even when the cell is empty.
 *   - Cell -> string: text as is (trimmed unless trim: false); numbers without float noise
 *     (0.1 + 0.2 -> "0.3", 6191234567890 -> "6191234567890"); booleans "true" / "false";
 *     dates "YYYY-MM-DD" (or full ISO when they have a time); formulas -> their cached result;
 *     rich text and hyperlinks -> their text; error cells -> the error code ("#DIV/0!").
 *   - Fully empty rows are skipped (line numbers stay the Excel ones).
 *   - Throws BadRequestException when the file is not a readable .xlsx, the sheet is missing,
 *     the header row is empty or there are more than `maxRows` data rows.
 *
 * ── Writing ────────────────────────────────────────────────────────────────────────────────
 *   const buffer = await writeWorkbook([
 *     { name: 'Products',
 *       columns: [{ header: 'SKU', key: 'sku', width: 16 },
 *                 { header: 'Sale price', key: 'salePrice', numFmt: '#,##0.00' }],
 *       rows: [{ sku: 'A-1', salePrice: 12.5 }] },
 *   ]);
 *   sendXlsx(res, 'products.xlsx', buffer);   // in a controller method using @Res() res: Response
 *
 *   - Row values: string | number | boolean | Date | null | undefined, or a Decimal-like object
 *     (anything with toNumber(), e.g. Prisma.Decimal), written as a number.
 *     Strings are always stored as text, never as formulas, so "=1+1" cannot run in Excel.
 *   - The header row is bold, frozen and has an auto-filter. Sheet names are made Excel-safe
 *     (31 characters, no []:*?/\) and unique.
 *   - `isXlsx(buffer)` tells an .xlsx (zip) upload from a CSV one by its first bytes.
 */
import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Response } from 'express';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ReadSheetOptions {
  /** Sheet name or 1-based position. Default: the first sheet. */
  sheet?: string | number;
  /** Row holding the column names. Default 1. */
  headerRow?: number;
  /** Maximum number of data rows (after skipping empty ones). Default: no limit. */
  maxRows?: number;
  /** Trim text values. Default true. */
  trim?: boolean;
}

export interface SheetRow {
  /** Row number in Excel (the header is row `headerRow`) */
  line: number;
  /** Cell text by normalised header */
  values: Record<string, string>;
}

export interface SheetData {
  /** Normalised headers, in column order */
  headers: string[];
  rows: SheetRow[];
}

export type CellInput =
  string | number | boolean | Date | null | undefined | { toNumber(): number };

export interface WorkbookColumn {
  header: string;
  /** Property of each row object to write in this column */
  key: string;
  /** Width in characters. Default: fitted to the header, between 10 and 40. */
  width?: number;
  /** Excel number format, e.g. '0.00', '#,##0.00', 'yyyy-mm-dd', '0.00%' */
  numFmt?: string;
}

export interface WorkbookSheet {
  name: string;
  columns: WorkbookColumn[];
  rows: Array<Record<string, CellInput>>;
}

/** Lower case, no accents, every run of other characters becomes "_". Letters of any script are kept. */
export function normaliseHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

/** true when the bytes start like a zip archive (every .xlsx is one). */
export function isXlsx(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

/** One cell value as text. Exported for tests. */
export function cellToString(value: unknown, trim = true): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return trim ? value.trim() : value;
  if (typeof value === 'number') return numberToString(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) return dateToString(value);
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if ('formula' in v || 'sharedFormula' in v) return cellToString(v.result, trim);
    if (Array.isArray(v.richText)) {
      const text = (v.richText as { text?: string }[]).map((r) => r.text ?? '').join('');
      return trim ? text.trim() : text;
    }
    if ('hyperlink' in v) return cellToString(v.text, trim);
    if (typeof v.error === 'string') return v.error;
    if ('text' in v) return cellToString(v.text, trim);
  }
  return trim ? String(value).trim() : String(value);
}

function numberToString(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (Number.isInteger(n)) {
    // Integers below 1e21 print without exponent; larger ones are beyond Excel's precision anyway.
    return Math.abs(n) < 1e21 ? n.toFixed(0) : String(n);
  }
  // 15 significant digits is Excel's own precision: removes binary noise like 0.30000000000000004.
  const clean = Number(n.toPrecision(15));
  const s = String(clean);
  if (!/e/i.test(s)) return s;
  return clean.toFixed(20).replace(/0+$/, '').replace(/\.$/, '');
}

function dateToString(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const iso = d.toISOString();
  // exceljs gives dates in UTC; a date without time is midnight UTC.
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

/** Reads one sheet into rows keyed by normalised header. See the file header for the rules. */
export async function readSheet(buffer: Buffer, opts: ReadSheetOptions = {}): Promise<SheetData> {
  const trim = opts.trim ?? true;
  const headerRow = opts.headerRow ?? 1;
  const workbook = new ExcelJS.Workbook();
  try {
    // exceljs' typing predates the generic Buffer of recent @types/node.
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new BadRequestException('The file is not a valid Excel workbook (.xlsx)');
  }

  const sheet =
    opts.sheet === undefined
      ? workbook.worksheets[0]
      : typeof opts.sheet === 'number'
        ? workbook.worksheets[opts.sheet - 1]
        : workbook.getWorksheet(opts.sheet);
  if (!sheet) {
    throw new BadRequestException(
      opts.sheet === undefined
        ? 'The workbook has no sheet'
        : `The workbook has no sheet "${opts.sheet}"`,
    );
  }

  // Column number -> normalised header.
  const columns = new Map<number, string>();
  const seen = new Map<string, number>();
  sheet.getRow(headerRow).eachCell({ includeEmpty: false }, (cell, col) => {
    const base = normaliseHeader(cellToString(cell.value));
    if (!base) return;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    columns.set(col, count === 1 ? base : `${base}_${count}`);
  });
  if (!columns.size)
    throw new BadRequestException(`Row ${headerRow} must contain the column names`);
  const headers = [...columns.entries()].sort((a, b) => a[0] - b[0]).map(([, h]) => h);

  const rows: SheetRow[] = [];
  for (let line = headerRow + 1; line <= sheet.rowCount; line++) {
    const row = sheet.getRow(line);
    const values: Record<string, string> = {};
    let filled = false;
    for (const [col, header] of columns) {
      const text = cellToString(row.getCell(col).value, trim);
      values[header] = text;
      if (text.trim() !== '') filled = true;
    }
    if (!filled) continue;
    rows.push({ line, values });
    if (opts.maxRows !== undefined && rows.length > opts.maxRows) {
      throw new BadRequestException(`At most ${opts.maxRows} rows can be read at once`);
    }
  }
  return { headers, rows };
}

/** Excel limits: 31 characters, none of []:*?/\ , unique (case-insensitive). */
function safeSheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Sheet').slice(0, 31);
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) {
    const suffix = ` (${i})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function toCellValue(v: CellInput): ExcelJS.CellValue {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) return v.toNumber();
  // Strings stay strings: exceljs only writes a formula for { formula } objects.
  return v;
}

/** Builds an .xlsx file. See the file header for the rules. */
export async function writeWorkbook(sheets: WorkbookSheet[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.created = new Date();
  const used = new Set<string>();

  for (const spec of sheets) {
    const sheet = workbook.addWorksheet(safeSheetName(spec.name, used), {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    sheet.columns = spec.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? Math.min(40, Math.max(10, c.header.length + 2)),
      style: c.numFmt ? { numFmt: c.numFmt } : undefined,
    }));
    for (const row of spec.rows) {
      const values: Record<string, ExcelJS.CellValue> = {};
      for (const c of spec.columns) values[c.key] = toCellValue(row[c.key]);
      sheet.addRow(values);
    }
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF5' } };
    if (spec.columns.length) {
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: spec.columns.length },
      };
    }
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

/**
 * Sends an .xlsx download. Use it in a handler that takes `@Res() res: Response`
 * (Nest then leaves the response to you). The file name may contain any characters.
 */
export function sendXlsx(res: Response, filename: string, buffer: Buffer): void {
  const name = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', XLSX_MIME);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  );
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  res.end(buffer);
}
