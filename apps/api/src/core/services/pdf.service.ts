/**
 * PdfService — A4 PDFs with the company header, injectable everywhere (@Global CoreServicesModule).
 *
 *   render(title: string, draw: PdfDraw, opts?: PdfRenderOptions): Promise<Buffer>
 *     Creates the document, calls `draw(doc, ctx)` to write the body (pdfkit API, cursor starts
 *     under the header at ctx.top), then stamps on EVERY page: header (logo, name, legal name,
 *     address, tax ID, phone / email) and footer (company name, "Page X / Y").
 *     Use ctx.ensureSpace(h) before drawing a block of height h: it adds a page when needed.
 *
 *   businessDocument(spec: PdfBusinessDocumentSpec, opts?): Promise<Buffer>
 *     Generic layout for purchase orders, quotations, invoices, delivery notes: title, number,
 *     date + extra fields, partner block, lines table with configurable columns (header row
 *     repeated after a page break), totals, notes. All labels come from the caller (translate them).
 *
 *   PdfService.send(res, buffer, filename, inline = true): writes the HTTP response
 *     (use with @Res() res: Response).
 *
 * Languages: left-to-right documents use the built-in Helvetica (WinAnsi; Arabic letters and
 * other characters outside Latin-1 print as "?"). With `rtl: true` (Arabic) the document uses the
 * embedded Amiri font and a mirrored, right-to-left layout (see pdf-rtl.ts): callers keep
 * placing their blocks left to right and pass translated labels.
 * The logo is embedded only when it is PNG or JPEG (the upload accepts only those).
 */
import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { companyLogoDir, LOGO_FILE_PATTERN } from './company-files';
import { installLatinOnly, installRtl } from './pdf-rtl';

export type PdfDoc = PDFKit.PDFDocument;

export interface PdfCompany {
  name: string;
  legalName?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  taxId?: string | null;
  /** Absolute path of a PNG / JPEG file, or null. */
  logoPath?: string | null;
}

export interface PdfLabels {
  /** "Page" in "Page 2 / 5" */
  page: string;
  /** Printed before the tax ID, e.g. "Tax ID" */
  taxId: string;
}

export interface PdfRenderOptions {
  labels?: Partial<PdfLabels>;
  /** Overrides the company read from the database (tests, previews). */
  company?: PdfCompany;
  /** Arabic document: embedded Arabic font, right-to-left layout. */
  rtl?: boolean;
}

export interface PdfContext {
  company: PdfCompany;
  left: number;
  right: number;
  width: number;
  /** y where the body starts on every page */
  top: number;
  /** last y usable by the body on every page */
  bottom: number;
  /** Adds a page when fewer than `height` points remain. Returns true when a page was added. */
  ensureSpace(height: number): boolean;
  /** Right-to-left document (layout mirrored by the service). */
  rtl: boolean;
}

export type PdfDraw = (doc: PdfDoc, ctx: PdfContext) => void | Promise<void>;

export interface PdfColumn {
  key: string;
  header: string;
  /** Relative width (weights are scaled to the page width). */
  width: number;
  align?: 'left' | 'right' | 'center';
}

export interface PdfBusinessDocumentSpec {
  /** e.g. "INVOICE", "PURCHASE ORDER" */
  title: string;
  number: string;
  /** Date or preformatted string; Dates are printed as YYYY-MM-DD. */
  date: Date | string;
  /** Labels for number and date, default "No." and "Date". */
  numberLabel?: string;
  dateLabel?: string;
  /** Extra header fields, e.g. due date, reference, warehouse. */
  fields?: { label: string; value: string }[];
  /** Customer / supplier block. */
  partner?: { label: string; name: string; lines?: (string | null | undefined)[] };
  columns: PdfColumn[];
  rows: Record<string, string | number | null | undefined>[];
  /** Printed right-aligned under the table, e.g. Subtotal / Tax / Total. */
  totals?: { label: string; value: string; bold?: boolean }[];
  notesLabel?: string;
  notes?: string | null;
}

const MARGIN = 40;
const HEADER_TOP = 30;
const BODY_TOP = 125;
const FOOTER_HEIGHT = 45;
const LINE_COLOR = '#d0d5dd';
const MUTED = '#555555';
const DEFAULT_LABELS: PdfLabels = { page: 'Page', taxId: 'Tax ID' };

/** WinAnsi extras above U+00FF that the built-in fonts can print. */
const WIN_ANSI_EXTRAS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/** Arabic letters are kept: printed by RTL documents, turned into "?" by the others. */
const isArabic = (c: number) => (c >= 0x0590 && c <= 0x08ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff);

/** Replaces characters the PDF fonts cannot print. Exported for tests. */
export function pdfSafe(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  let out = '';
  for (const ch of String(text)) {
    const c = ch.codePointAt(0)!;
    const ok =
      c === 10 ||
      c === 9 ||
      (c >= 0x20 && c <= 0x7e) ||
      (c >= 0xa0 && c <= 0xff) ||
      WIN_ANSI_EXTRAS.has(ch) ||
      isArabic(c);
    out += ok ? ch : '?';
  }
  return out;
}

/** Scales relative column weights to absolute widths summing to `total`. Exported for tests. */
export function columnWidths(columns: PdfColumn[], total: number): number[] {
  const sum = columns.reduce((s, c) => s + Math.max(c.width, 0), 0) || 1;
  return columns.map((c) => (Math.max(c.width, 0) / sum) * total);
}

function formatDate(d: Date | string): string {
  if (typeof d === 'string') return d;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

@Injectable()
export class PdfService {
  constructor(private readonly prisma: PrismaService) {}

  async render(title: string, draw: PdfDraw, opts: PdfRenderOptions = {}): Promise<Buffer> {
    const company = opts.company ?? (await this.loadCompany());
    const labels = { ...DEFAULT_LABELS, ...opts.labels };
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: BODY_TOP, bottom: FOOTER_HEIGHT + 15, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: { Title: pdfSafe(title), Author: pdfSafe(company.name) },
    });
    const rtl = !!opts.rtl;
    if (rtl) installRtl(doc, { left: MARGIN, right: doc.page.width - MARGIN });
    else installLatinOnly(doc);
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    const bottom = doc.page.height - doc.page.margins.bottom;
    const ctx: PdfContext = {
      company,
      left: MARGIN,
      right: doc.page.width - MARGIN,
      width: doc.page.width - 2 * MARGIN,
      top: BODY_TOP,
      bottom,
      ensureSpace(height: number) {
        if (doc.y + height <= bottom) return false;
        doc.addPage();
        return true;
      },
      rtl,
    };

    doc.font('Helvetica').fontSize(10).fillColor('black');
    try {
      await draw(doc, ctx);
    } catch (e) {
      doc.end();
      throw e;
    }

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      this.drawHeader(doc, company, labels, rtl);
      this.drawFooter(doc, company, labels, i + 1, range.count);
    }
    doc.end();
    return done;
  }

  async businessDocument(spec: PdfBusinessDocumentSpec, opts: PdfRenderOptions = {}): Promise<Buffer> {
    return this.render(
      `${spec.title} ${spec.number}`,
      (doc, ctx) => drawBusinessDocument(doc, ctx, spec),
      opts,
    );
  }

  static send(res: Response, pdf: Buffer, filename: string, inline = true) {
    const safe = filename.replace(/[^A-Za-z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${safe}"`);
    res.setHeader('Content-Length', pdf.length);
    res.setHeader('Cache-Control', 'no-store');
    res.end(pdf);
  }

  /** Company block as stored in the settings (logo resolved to a file path). */
  async loadCompany(): Promise<PdfCompany> {
    const s = await this.prisma.companySettings.findUnique({ where: { id: 1 } });
    if (!s) return { name: 'My Company' };
    let logoPath: string | null = null;
    if (s.logoUrl && LOGO_FILE_PATTERN.test(s.logoUrl)) {
      const p = join(companyLogoDir(), s.logoUrl);
      if (existsSync(p)) logoPath = p;
    }
    return {
      name: s.name,
      legalName: s.legalName,
      address: s.address,
      phone: s.phone,
      email: s.email,
      taxId: s.taxId,
      logoPath,
    };
  }

  private drawHeader(doc: PdfDoc, c: PdfCompany, labels: PdfLabels, rtl = false) {
    const right = doc.page.width - MARGIN;
    let textLeft = MARGIN;
    if (c.logoPath) {
      try {
        // Images are not mirrored by the RTL layout: put the logo on the right in Arabic.
        doc.image(c.logoPath, rtl ? right - 130 : MARGIN, HEADER_TOP, rtl ? { fit: [130, 70], align: 'right' } : { fit: [130, 70] });
        textLeft = MARGIN + 150;
      } catch {
        // Unreadable image: print the header without it.
      }
    }
    const width = right - textLeft;
    const opts = { width, align: 'right' as const, lineBreak: false, ellipsis: true };
    let y = HEADER_TOP;
    doc.font('Helvetica-Bold').fontSize(13).fillColor('black');
    doc.text(pdfSafe(c.name), textLeft, y, opts);
    y += 17;
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
    const lines = [
      c.legalName && c.legalName !== c.name ? c.legalName : null,
      ...(c.address ? c.address.split(/\r?\n/).slice(0, 3) : []),
      c.taxId ? `${labels.taxId}: ${c.taxId}` : null,
      [c.phone, c.email].filter(Boolean).join('  ·  ') || null,
    ].filter((l): l is string => !!l);
    for (const line of lines.slice(0, 6)) {
      doc.text(pdfSafe(line), textLeft, y, opts);
      y += 11;
    }
    doc
      .moveTo(MARGIN, BODY_TOP - 12)
      .lineTo(right, BODY_TOP - 12)
      .lineWidth(0.7)
      .strokeColor(LINE_COLOR)
      .stroke();
    doc.fillColor('black');
  }

  private drawFooter(doc: PdfDoc, c: PdfCompany, labels: PdfLabels, page: number, pages: number) {
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing inside the margin must not add a page
    const y = doc.page.height - FOOTER_HEIGHT;
    const right = doc.page.width - MARGIN;
    const width = right - MARGIN;
    doc.moveTo(MARGIN, y - 6).lineTo(right, y - 6).lineWidth(0.7).strokeColor(LINE_COLOR).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(MUTED);
    const left = [c.name, c.taxId ? `${labels.taxId}: ${c.taxId}` : null].filter(Boolean).join('  ·  ');
    doc.text(pdfSafe(left), MARGIN, y, { width: width - 90, lineBreak: false, ellipsis: true });
    doc.text(pdfSafe(`${labels.page} ${page} / ${pages}`), right - 90, y, {
      width: 90,
      align: 'right',
      lineBreak: false,
    });
    doc.page.margins.bottom = bottomMargin;
    doc.fillColor('black');
  }
}

const CELL_PAD = 4;

/** Body of a business document. Exported so modules can reuse it inside their own render(). */
export function drawBusinessDocument(doc: PdfDoc, ctx: PdfContext, spec: PdfBusinessDocumentSpec) {
  const { left, width } = ctx;
  const top = doc.y;

  // Title (left) and number / date / fields (right).
  doc.font('Helvetica-Bold').fontSize(18).fillColor('black');
  doc.text(pdfSafe(spec.title), left, top, { width: width * 0.55 });
  const titleBottom = doc.y;

  const fields = [
    { label: spec.numberLabel ?? 'No.', value: spec.number },
    { label: spec.dateLabel ?? 'Date', value: formatDate(spec.date) },
    ...(spec.fields ?? []),
  ];
  const fx = left + width * 0.55;
  const fw = width * 0.45;
  let fy = top + 2;
  for (const f of fields) {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED);
    doc.text(pdfSafe(f.label), fx, fy, { width: fw * 0.4, lineBreak: false, ellipsis: true });
    doc.font('Helvetica-Bold').fillColor('black');
    doc.text(pdfSafe(f.value), fx + fw * 0.4, fy, { width: fw * 0.6, align: 'right' });
    fy = Math.max(doc.y, fy + 13);
  }
  let y = Math.max(titleBottom, fy) + 12;

  // Partner block.
  if (spec.partner) {
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
    doc.text(pdfSafe(spec.partner.label).toUpperCase(), left, y, { width: width * 0.55 });
    doc.font('Helvetica-Bold').fontSize(11).fillColor('black');
    doc.text(pdfSafe(spec.partner.name), left, doc.y + 2, { width: width * 0.55 });
    doc.font('Helvetica').fontSize(9);
    for (const line of spec.partner.lines ?? []) {
      if (line) doc.text(pdfSafe(line), left, doc.y, { width: width * 0.55 });
    }
    y = doc.y + 14;
  }
  doc.y = y;

  // Lines table.
  const widths = columnWidths(spec.columns, width);
  const xs: number[] = [];
  let x = left;
  for (const w of widths) {
    xs.push(x);
    x += w;
  }

  const rowHeight = (cells: string[], font: string, size: number) => {
    doc.font(font).fontSize(size);
    const h = cells.map((t, i) => doc.heightOfString(t || ' ', { width: widths[i] - 2 * CELL_PAD }));
    return Math.max(...h) + 2 * CELL_PAD;
  };

  const drawRow = (cells: string[], font: string, size: number, fill?: string) => {
    const h = rowHeight(cells, font, size);
    const rowTop = doc.y;
    if (fill) doc.rect(left, rowTop, width, h).fillColor(fill).fill();
    doc.font(font).fontSize(size).fillColor('black');
    cells.forEach((t, i) => {
      doc.text(t, xs[i] + CELL_PAD, rowTop + CELL_PAD, {
        width: widths[i] - 2 * CELL_PAD,
        align: spec.columns[i].align ?? 'left',
      });
    });
    doc
      .moveTo(left, rowTop + h)
      .lineTo(left + width, rowTop + h)
      .lineWidth(0.5)
      .strokeColor(LINE_COLOR)
      .stroke();
    doc.y = rowTop + h;
    doc.x = left;
  };

  const headerCells = spec.columns.map((c) => pdfSafe(c.header));
  const headerH = rowHeight(headerCells, 'Helvetica-Bold', 9);
  const drawHeaderRow = () => drawRow(headerCells, 'Helvetica-Bold', 9, '#eef1f5');

  ctx.ensureSpace(headerH * 2 + 10);
  drawHeaderRow();
  for (const row of spec.rows) {
    const cells = spec.columns.map((c) => pdfSafe(row[c.key]));
    const h = rowHeight(cells, 'Helvetica', 9);
    if (ctx.ensureSpace(h)) drawHeaderRow();
    drawRow(cells, 'Helvetica', 9);
  }

  // Totals.
  const totals = spec.totals ?? [];
  if (totals.length) {
    doc.y += 8;
    ctx.ensureSpace(totals.length * 16 + 4);
    const tx = left + width * 0.55;
    const tw = width * 0.45;
    for (const t of totals) {
      const ty = doc.y;
      doc
        .font(t.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(t.bold ? 11 : 9.5)
        .fillColor('black');
      doc.text(pdfSafe(t.label), tx, ty, { width: tw * 0.55, lineBreak: false, ellipsis: true });
      doc.text(pdfSafe(t.value), tx + tw * 0.55, ty, { width: tw * 0.45 - CELL_PAD, align: 'right' });
      doc.y = Math.max(doc.y, ty + (t.bold ? 16 : 14));
    }
  }

  // Notes.
  if (spec.notes) {
    doc.y += 14;
    doc.font('Helvetica').fontSize(9);
    const text = pdfSafe(spec.notes);
    const h = doc.heightOfString(text, { width }) + 14;
    ctx.ensureSpace(Math.min(h, 120));
    doc
      .fontSize(8.5)
      .fillColor(MUTED)
      .text(pdfSafe(spec.notesLabel ?? 'Notes').toUpperCase(), left, doc.y);
    doc.fontSize(9).fillColor('black').text(text, left, doc.y + 2, { width });
  }
}
