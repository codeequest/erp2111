import type { PdfBusinessDocumentSpec } from '../services/pdf.service';
import { D, round2 } from '../../common/document-totals';

/** Sample invoice used by GET settings/pdf-preview: 45 lines, so it spans two pages. */
export function buildPreviewSpec(currency: string): PdfBusinessDocumentSpec {
  const rows = Array.from({ length: 45 }, (_, i) => {
    const qty = (i % 7) + 1;
    const price = D(12.5).mul(i + 1);
    return {
      sku: `SKU-${String(i + 1).padStart(4, '0')}`,
      description:
        i % 9 === 0
          ? `Sample product ${i + 1} with a longer description that wraps onto a second line`
          : `Sample product ${i + 1}`,
      qty: String(qty),
      price: price.toFixed(2),
      tax: '19%',
      total: round2(price.mul(qty)).toFixed(2),
    };
  });
  const subtotal = rows.reduce((s, r) => s.add(r.total), D(0));
  const tax = round2(subtotal.mul(0.19));
  return {
    title: 'INVOICE',
    number: 'INV-2026-00042',
    date: new Date(),
    fields: [
      { label: 'Due date', value: 'in 30 days' },
      { label: 'Reference', value: 'PREVIEW' },
    ],
    partner: {
      label: 'Bill to',
      name: 'Sample Customer Ltd',
      lines: ['12 Example Street', '75001 Paris', 'Tax ID: FR00000000000'],
    },
    columns: [
      { key: 'sku', header: 'SKU', width: 1.3 },
      { key: 'description', header: 'Description', width: 4 },
      { key: 'qty', header: 'Qty', width: 0.8, align: 'right' },
      { key: 'price', header: 'Unit price', width: 1.3, align: 'right' },
      { key: 'tax', header: 'Tax', width: 0.8, align: 'right' },
      { key: 'total', header: 'Total', width: 1.4, align: 'right' },
    ],
    rows,
    totals: [
      { label: 'Subtotal', value: `${subtotal.toFixed(2)} ${currency}` },
      { label: 'Tax 19%', value: `${tax.toFixed(2)} ${currency}` },
      { label: 'Total', value: `${subtotal.add(tax).toFixed(2)} ${currency}`, bold: true },
    ],
    notesLabel: 'Notes',
    notes: 'This is a preview of the document layout. Payment by bank transfer within 30 days.',
  };
}
