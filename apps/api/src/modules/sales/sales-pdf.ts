import { SALES_ORDER_STATUS_LABELS, type SalesOrderDetail } from '@erp/shared';
import { PdfService } from '../../common/pdf/pdf.service';

const MUTED = '#64748b';
const TEXT = '#0f172a';

function day(iso: string) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function qty(v: string) {
  return Number(v).toLocaleString('en', { maximumFractionDigits: 4 });
}

function pct(v: string) {
  const n = Number(v);
  return n ? `${n.toLocaleString('en', { maximumFractionDigits: 2 })}%` : '—';
}

/**
 * The customer copy of a quotation or a sales order. Never shows costs or
 * margins, whatever the permissions of the person printing it.
 */
export function renderSalesPdf(pdf: PdfService, o: SalesOrderDetail): Promise<Buffer> {
  const isQuote = o.status === 'QUOTATION';
  const meta = [{ label: 'Date', value: day(o.orderDate) }];
  if (isQuote && o.validUntil) meta.push({ label: 'Valid until', value: day(o.validUntil) });
  if (!isQuote && o.quotationNo) meta.push({ label: 'Quotation', value: o.quotationNo });
  if (o.status === 'CANCELLED' || o.status === 'PARTIALLY_DELIVERED' || o.status === 'DELIVERED') {
    meta.push({ label: 'Status', value: SALES_ORDER_STATUS_LABELS[o.status] });
  }

  return pdf.render(
    {
      title: isQuote ? 'QUOTATION' : 'SALES ORDER',
      subtitle: o.number,
      meta,
      documentTitle: `${isQuote ? 'Quotation' : 'Sales order'} ${o.number}`,
    },
    (doc, ctx) => {
      // Customer block
      const c = o.customer;
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('CUSTOMER', ctx.left, doc.y);
      doc
        .font('Helvetica-Bold')
        .fontSize(11)
        .fillColor(TEXT)
        .text(c.name, { width: ctx.width / 2 });
      doc.font('Helvetica').fontSize(9).fillColor('#334155');
      const lines = [
        c.address,
        [c.phone, c.email].filter(Boolean).join('  ·  '),
        c.taxId ? `Tax ID: ${c.taxId}` : null,
        `Customer code: ${c.code}`,
      ].filter(Boolean);
      doc.text(lines.join('\n'), { width: ctx.width / 2 });
      doc.moveDown(1.2);

      if (o.status === 'CANCELLED') {
        doc
          .font('Helvetica-Bold')
          .fontSize(10)
          .fillColor('#b91c1c')
          .text('This order has been cancelled.', ctx.left, doc.y);
        doc.moveDown(0.6);
      }

      const hasDiscount = o.lines.some((l) => Number(l.discountPct) > 0);
      const columns = [
        { header: '#', width: 4, align: 'right' as const },
        { header: 'Item', width: hasDiscount ? 32 : 38 },
        { header: 'Qty', width: 10, align: 'right' as const },
        { header: 'Unit price', width: 13, align: 'right' as const },
        ...(hasDiscount ? [{ header: 'Disc.', width: 7, align: 'right' as const }] : []),
        { header: 'Tax', width: 7, align: 'right' as const },
        { header: 'Amount', width: 15, align: 'right' as const },
      ];
      const rows = o.lines.map((l) => [
        String(l.lineNo),
        `${l.product.name}\n${l.product.sku}`,
        `${qty(l.quantity)} ${l.unit.code}`,
        ctx.money(l.unitPrice),
        ...(hasDiscount ? [pct(l.discountPct)] : []),
        pct(l.taxRate),
        ctx.money(l.net),
      ]);
      pdf.table(doc, ctx, columns, rows);

      // Totals, right-aligned, kept together on one page.
      const totals: [string, string, boolean][] = [['Subtotal', ctx.money(o.subtotal), false]];
      if (Number(o.discountTotal) > 0) {
        totals.push(['Discount', `-${ctx.money(o.discountTotal)}`, false]); // Helvetica has no U+2212
      }
      totals.push(['Tax', ctx.money(o.taxTotal), false]);
      totals.push([`Total (${o.currency})`, ctx.money(o.total), true]);
      const boxW = 220;
      const needed = totals.length * 16 + 20;
      if (doc.y + needed > doc.page.height - doc.page.margins.bottom) doc.addPage();
      doc.moveDown(0.8);
      const x = ctx.left + ctx.width - boxW;
      for (const [label, value, bold] of totals) {
        const y = doc.y;
        if (bold) {
          doc.rect(x, y - 3, boxW, 18).fill('#f1f5f9');
        }
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(bold ? 10.5 : 9.5)
          .fillColor(bold ? TEXT : '#334155');
        doc.text(label, x + 6, y, { width: boxW / 2 - 6 });
        doc.text(value, x + boxW / 2, y, { width: boxW / 2 - 6, align: 'right' });
        doc.y = y + 16;
      }

      if (o.notes) {
        doc.moveDown(1.2);
        doc.font('Helvetica-Bold').fontSize(9).fillColor(TEXT).text('Notes', ctx.left, doc.y);
        doc.font('Helvetica').fontSize(9).fillColor('#334155').text(o.notes, { width: ctx.width });
      }
      if (isQuote) {
        doc.moveDown(1.2);
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(MUTED)
          .text(
            o.validUntil
              ? `This quotation is valid until ${day(o.validUntil)}. Prices exclude tax unless stated.`
              : 'Prices exclude tax unless stated.',
            ctx.left,
            doc.y,
            { width: ctx.width },
          );
      }
    },
  );
}
