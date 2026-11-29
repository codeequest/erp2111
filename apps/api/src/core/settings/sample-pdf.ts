import { PdfService } from '../../common/pdf/pdf.service';

/**
 * A sample document for the settings screen: shows how the company header,
 * footer and page numbers look before any real document type exists.
 * Long enough to need two pages, so the page numbers and the repeated table
 * header can be checked.
 */
export function renderSamplePdf(pdf: PdfService): Promise<Buffer> {
  const today = new Date().toLocaleDateString('en-GB');
  return pdf.render(
    {
      title: 'SAMPLE',
      subtitle: 'DOC-2026-00042',
      meta: [
        { label: 'Date', value: today },
        { label: 'Prepared by', value: 'ERP' },
      ],
      documentTitle: 'PDF template preview',
    },
    (doc, ctx) => {
      doc.font('Helvetica-Bold').fontSize(11).text('This is a preview of the PDF template.');
      doc
        .moveDown(0.3)
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#475569')
        .text(
          'Every document (invoices, orders, delivery notes…) uses this header and footer. ' +
            'Change the company name, address, tax ID and logo in Settings › Company.',
          { width: ctx.width },
        );
      doc.moveDown();

      const rows = Array.from({ length: 45 }, (_, i) => {
        const qty = (i % 7) + 1;
        const price = 2.5 + i * 1.25;
        return [
          String(i + 1),
          `Sample item ${i + 1}`,
          String(qty),
          ctx.money(price),
          ctx.money(qty * price),
        ];
      });
      pdf.table(
        doc,
        ctx,
        [
          { header: '#', width: 6, align: 'right' },
          { header: 'Description', width: 44 },
          { header: 'Qty', width: 10, align: 'right' },
          { header: 'Unit price', width: 20, align: 'right' },
          { header: 'Total', width: 20, align: 'right' },
        ],
        rows,
      );
    },
  );
}
