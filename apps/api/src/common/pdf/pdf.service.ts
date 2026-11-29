import { Injectable, Logger } from '@nestjs/common';
import { CompanySettings } from '@prisma/client';
import { existsSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { SettingsService } from '../../core/settings/settings.service';

export type PdfDoc = PDFKit.PDFDocument;

export interface PdfDocumentOptions {
  /** Big title at the top right, e.g. "INVOICE" */
  title: string;
  /** Shown under the title, e.g. the document number INV-2026-00042 */
  subtitle?: string;
  /** Label / value pairs under the title, e.g. [{ label: 'Date', value: '29/11/2026' }] */
  meta?: { label: string; value: string }[];
  /** PDF metadata (the viewer's window title); defaults to title + subtitle */
  documentTitle?: string;
}

/** What a document body can use to lay itself out. */
export interface PdfContext {
  company: CompanySettings;
  /** Left edge and width of the printable area */
  left: number;
  width: number;
  /** Formats an amount in the company currency, e.g. "1,234.500 TND" */
  money(amount: string | number): string;
}

export interface PdfColumn {
  header: string;
  /** Share of the table width (columns are scaled to fill it) */
  width: number;
  align?: 'left' | 'right' | 'center';
}

const PAGE_MARGIN = 40;
const HEADER_HEIGHT = 110;
const FOOTER_HEIGHT = 40;
const MUTED = '#64748b';
const RULE = '#cbd5e1';
const TEXT = '#0f172a';

/**
 * The base PDF template every document uses (invoices, orders, delivery
 * notes…): company header with logo, a footer with the company's legal details,
 * and "Page x of y" on every page. Callers only draw the body:
 *
 *   const pdf = await this.pdf.render({ title: 'INVOICE', subtitle: number }, (doc, ctx) => {
 *     this.pdf.table(doc, ctx, columns, rows);
 *   });
 *
 * The header and footer are drawn after the body, on every page, so the body
 * can flow over as many pages as it needs.
 */
@Injectable()
export class PdfService {
  private readonly logger = new Logger(PdfService.name);

  constructor(private readonly settings: SettingsService) {}

  async render(
    options: PdfDocumentOptions,
    body: (doc: PdfDoc, ctx: PdfContext) => void | Promise<void>,
  ): Promise<Buffer> {
    const company = await this.settings.companyRecord();
    const doc = new PDFDocument({
      size: 'A4',
      bufferPages: true,
      margins: {
        top: PAGE_MARGIN + HEADER_HEIGHT,
        bottom: PAGE_MARGIN + FOOTER_HEIGHT,
        left: PAGE_MARGIN,
        right: PAGE_MARGIN,
      },
      info: {
        Title: options.documentTitle ?? [options.title, options.subtitle].filter(Boolean).join(' '),
        Author: company.name,
        Producer: 'ERP',
      },
    });
    const done = collect(doc);

    const width = doc.page.width - PAGE_MARGIN * 2;
    const money = moneyFormatter(company.currency);
    doc.font('Helvetica').fontSize(10).fillColor(TEXT);
    await body(doc, { company, left: PAGE_MARGIN, width, money });

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      this.drawHeader(doc, company, options);
      this.drawFooter(doc, company, i - range.start + 1, range.count);
    }
    doc.end();
    return done;
  }

  /**
   * Draws a simple table that breaks across pages and repeats its header row.
   * Rows are arrays of already-formatted strings.
   */
  table(doc: PdfDoc, ctx: PdfContext, columns: PdfColumn[], rows: string[][]): void {
    const total = columns.reduce((s, c) => s + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * ctx.width);
    const pad = 4;

    const drawRow = (cells: string[], bold: boolean) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      const heights = cells.map((t, i) => doc.heightOfString(t, { width: widths[i] - pad * 2 }));
      const h = Math.max(...heights) + pad * 2;
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        if (!bold)
          drawRow(
            columns.map((c) => c.header),
            true,
          );
      }
      const y = doc.y;
      if (bold) doc.rect(ctx.left, y, ctx.width, h).fill('#f1f5f9');
      let x = ctx.left;
      cells.forEach((t, i) => {
        doc
          .fillColor(bold ? MUTED : TEXT)
          .text(t, x + pad, y + pad, { width: widths[i] - pad * 2, align: columns[i].align });
        x += widths[i];
      });
      doc
        .moveTo(ctx.left, y + h)
        .lineTo(ctx.left + ctx.width, y + h)
        .lineWidth(0.5)
        .strokeColor(RULE)
        .stroke();
      doc.x = ctx.left;
      doc.y = y + h;
    };

    drawRow(
      columns.map((c) => c.header),
      true,
    );
    for (const r of rows) drawRow(r, false);
    doc.font('Helvetica').fontSize(10).fillColor(TEXT);
  }

  private drawHeader(doc: PdfDoc, c: CompanySettings, o: PdfDocumentOptions) {
    const left = PAGE_MARGIN;
    const top = PAGE_MARGIN;
    const width = doc.page.width - PAGE_MARGIN * 2;
    const half = width / 2;

    // Left: logo, then the company block next to it.
    let textX = left;
    const logo = this.settings.logoFilePath(c);
    if (logo && existsSync(logo)) {
      try {
        doc.image(logo, left, top, { fit: [70, 70], valign: 'center' });
        textX = left + 80;
      } catch (e) {
        this.logger.warn(`Could not draw the company logo: ${(e as Error).message}`);
      }
    }
    const blockWidth = half - (textX - left);
    doc.font('Helvetica-Bold').fontSize(14).fillColor(TEXT);
    doc.text(c.name, textX, top, {
      width: blockWidth,
      lineBreak: true,
      height: 36,
      ellipsis: true,
    });
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
    const lines = [c.legalName, c.address, [c.phone, c.email].filter(Boolean).join('  ·  ')]
      .filter(Boolean)
      .join('\n');
    if (lines) doc.text(lines, textX, doc.y + 2, { width: blockWidth, height: 50, ellipsis: true });

    // Right: document title, subtitle and meta.
    doc.font('Helvetica-Bold').fontSize(18).fillColor(TEXT);
    doc.text(o.title, left + half, top, { width: half, align: 'right' });
    if (o.subtitle) {
      doc.font('Helvetica').fontSize(11).fillColor(TEXT);
      doc.text(o.subtitle, left + half, doc.y + 2, { width: half, align: 'right' });
    }
    if (o.meta?.length) {
      doc.fontSize(8.5).fillColor(MUTED);
      doc.text(o.meta.map((m) => `${m.label}: ${m.value}`).join('\n'), left + half, doc.y + 4, {
        width: half,
        align: 'right',
      });
    }

    const ruleY = top + HEADER_HEIGHT - 14;
    doc
      .moveTo(left, ruleY)
      .lineTo(left + width, ruleY)
      .lineWidth(1)
      .strokeColor(RULE)
      .stroke();
  }

  private drawFooter(doc: PdfDoc, c: CompanySettings, page: number, pages: number) {
    const left = PAGE_MARGIN;
    const width = doc.page.width - PAGE_MARGIN * 2;
    const y = doc.page.height - PAGE_MARGIN - FOOTER_HEIGHT + 12;

    // Text in the bottom margin would make PDFKit start a new page.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc
      .moveTo(left, y)
      .lineTo(left + width, y)
      .lineWidth(0.5)
      .strokeColor(RULE)
      .stroke();
    const legal = [c.legalName ?? c.name, c.taxId ? `Tax ID: ${c.taxId}` : null, c.phone, c.email]
      .filter(Boolean)
      .join('  ·  ');
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    doc.text(legal, left, y + 8, { width: width - 90, lineBreak: false, ellipsis: true });
    doc.text(`Page ${page} of ${pages}`, left + width - 90, y + 8, {
      width: 90,
      align: 'right',
      lineBreak: false,
    });

    doc.page.margins.bottom = bottom;
  }
}

function collect(doc: PdfDoc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

/** Amount in the company currency with the currency's own decimals (TND has 3). */
export function moneyFormatter(currency: string): (amount: string | number) => string {
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
  } catch {
    // Unknown code: keep 2 decimals.
  }
  const nf = new Intl.NumberFormat('en', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return (amount) => `${nf.format(Number(amount))} ${currency}`;
}
