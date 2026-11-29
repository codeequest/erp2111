import { columnWidths, pdfSafe, PdfService } from './pdf.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { buildPreviewSpec } from '../settings/pdf-preview';

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('PdfService', () => {
  const service = new PdfService({} as PrismaService);
  const company = { name: 'Acme', address: '1 Main St\nTown', taxId: 'TX-1', email: 'a@b.c' };

  it('renders a one-page document', async () => {
    const pdf = await service.render('Test', (doc) => void doc.text('Hello'), { company });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBe(1);
  });

  it('breaks a long lines table onto several pages', async () => {
    const pdf = await service.businessDocument(buildPreviewSpec('USD'), { company });
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(2);
  });

  it('handles an empty table and missing optional blocks', async () => {
    const pdf = await service.businessDocument(
      {
        title: 'DELIVERY NOTE',
        number: 'DN-00001',
        date: '2026-01-01',
        columns: [{ key: 'a', header: 'A', width: 1 }],
        rows: [],
      },
      { company: { name: 'X' } },
    );
    expect(pageCount(pdf)).toBe(1);
  });

  it('replaces characters the PDF fonts cannot print (Arabic is kept for RTL documents)', () => {
    expect(pdfSafe('Café € — ok')).toBe('Café € — ok');
    expect(pdfSafe('شركة')).toBe('شركة');
    expect(pdfSafe('漢字')).toBe('??');
    expect(pdfSafe(null)).toBe('');
    expect(pdfSafe(12)).toBe('12');
  });

  it('scales column weights to the page width', () => {
    const w = columnWidths(
      [
        { key: 'a', header: 'A', width: 1 },
        { key: 'b', header: 'B', width: 3 },
      ],
      400,
    );
    expect(w).toEqual([100, 300]);
  });
});
