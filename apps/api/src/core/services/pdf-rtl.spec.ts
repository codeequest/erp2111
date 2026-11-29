import { existsSync } from 'node:fs';
import { RTL_FONTS, visualOrder } from './pdf-rtl';
import { PdfService } from './pdf.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { buildPreviewSpec } from '../settings/pdf-preview';

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('visualOrder (right-to-left lines)', () => {
  it('reverses Arabic words', () => {
    expect(visualOrder(['شركة', 'النور', 'للتجارة'])).toEqual(['للتجارة', 'النور', 'شركة']);
  });

  it('keeps a number or a code where Arabic reading expects it', () => {
    expect(visualOrder(['رقم', 'INV-2026-00008'])).toEqual(['INV-2026-00008', 'رقم']);
    expect(visualOrder(['المجموع', '108.89', 'د.ت'])).toEqual(['د.ت', '108.89', 'المجموع']);
  });

  it('keeps runs of Latin words (and the neutral words inside them) left to right', () => {
    expect(visualOrder(['العميل', 'QA-FIN', 'Client'])).toEqual(['QA-FIN', 'Client', 'العميل']);
    expect(visualOrder(['صفحة', '2', '/', '5'])).toEqual(['2', '/', '5', 'صفحة']);
    expect(visualOrder(['1', '234.50', 'TND'])).toEqual(['1', '234.50', 'TND']);
  });

  it('mirrors brackets in right-to-left words only', () => {
    expect(visualOrder(['استلمه', '(الاسم،', 'الإمضاء):'])).toEqual(['الإمضاء(:', ')الاسم،', 'استلمه']);
    expect(visualOrder(['الحالة', '(50%)'])).toEqual(['(50%)', 'الحالة']);
  });
});

describe('PdfService right-to-left', () => {
  const service = new PdfService({} as PrismaService);
  const company = { name: 'شركة النور', address: 'شارع الحبيب بورقيبة\nتونس', taxId: '1234567/A' };

  it('ships the Arabic font', () => {
    expect(existsSync(RTL_FONTS.regular)).toBe(true);
    expect(existsSync(RTL_FONTS.bold)).toBe(true);
  });

  it('renders an Arabic document with the embedded font, over several pages', async () => {
    const spec = { ...buildPreviewSpec('TND'), title: 'فاتورة', partner: { label: 'العميل', name: 'شركة الأمل', lines: ['صفاقس'] } };
    const pdf = await service.businessDocument(spec, { company, rtl: true, labels: { page: 'صفحة', taxId: 'المعرف الجبائي' } });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(2);
    expect(pdf.toString('latin1')).toMatch(/Amiri/);
  });

  it('keeps Helvetica for left-to-right documents, even with Arabic data', async () => {
    const pdf = await service.render('Test', (doc) => void doc.text('Client شركة'), { company });
    expect(pdf.toString('latin1')).not.toMatch(/Amiri/);
    expect(pdf.toString('latin1')).toMatch(/Helvetica/);
  });
});
