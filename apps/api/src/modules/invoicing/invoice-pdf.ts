import { Prisma } from '@prisma/client';
import type { PdfBusinessDocumentSpec, PdfLabels } from '../../core/services/pdf.service';
import type { InvoiceWithDetail } from './invoices.service';

/** Arabic prints right to left with the embedded Arabic font (PdfService rtl). */
export type InvoicePdfLang = 'en' | 'fr' | 'ar';

const LABELS = {
  en: {
    invoice: 'INVOICE',
    creditNote: 'CREDIT NOTE',
    draft: 'DRAFT',
    number: 'No.',
    date: 'Date',
    dueDate: 'Due date',
    order: 'Sales order',
    originalInvoice: 'Corrects invoice',
    status: 'Status',
    cancelled: 'CANCELLED',
    customer: 'Customer',
    taxId: 'Tax ID',
    sku: 'Ref.',
    description: 'Description',
    qty: 'Qty',
    unit: 'Unit',
    price: 'Unit price',
    discount: 'Disc. %',
    tax: 'Tax %',
    total: 'Total',
    subtotal: 'Subtotal',
    discountTotal: 'Discount',
    taxTotal: 'Tax',
    grandTotal: 'Total',
    paid: 'Paid',
    due: 'Amount due',
    notes: 'Notes',
    page: 'Page',
  },
  fr: {
    invoice: 'FACTURE',
    creditNote: 'AVOIR',
    draft: 'BROUILLON',
    number: 'N°',
    date: 'Date',
    dueDate: 'Échéance',
    order: 'Commande',
    originalInvoice: 'Corrige la facture',
    status: 'Statut',
    cancelled: 'ANNULÉE',
    customer: 'Client',
    taxId: 'N° fiscal',
    sku: 'Réf.',
    description: 'Désignation',
    qty: 'Qté',
    unit: 'Unité',
    price: 'Prix unitaire',
    discount: 'Rem. %',
    tax: 'TVA %',
    total: 'Total',
    subtotal: 'Sous-total',
    discountTotal: 'Remise',
    taxTotal: 'TVA',
    grandTotal: 'Total TTC',
    paid: 'Payé',
    due: 'Reste à payer',
    notes: 'Notes',
    page: 'Page',
  },
  ar: {
    invoice: 'فاتورة',
    creditNote: 'إشعار دائن',
    draft: 'مسودة',
    number: 'الرقم',
    date: 'التاريخ',
    dueDate: 'تاريخ الاستحقاق',
    order: 'طلب العميل',
    originalInvoice: 'تصحيح للفاتورة',
    status: 'الحالة',
    cancelled: 'ملغاة',
    customer: 'العميل',
    taxId: 'المعرف الجبائي',
    sku: 'المرجع',
    description: 'البيان',
    qty: 'الكمية',
    unit: 'الوحدة',
    price: 'سعر الوحدة',
    discount: 'الخصم %',
    tax: 'الضريبة %',
    total: 'المجموع',
    subtotal: 'المجموع الفرعي',
    discountTotal: 'الخصم',
    taxTotal: 'الضريبة',
    grandTotal: 'المجموع شامل الضريبة',
    paid: 'المدفوع',
    due: 'المبلغ المتبقي',
    notes: 'ملاحظات',
    page: 'صفحة',
  },
} as const;

const fmt = (v: Prisma.Decimal, dp = 2) => v.toFixed(dp).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const qty = (v: Prisma.Decimal) => v.toDecimalPlaces(4).toString();

export function buildInvoicePdf(
  i: InvoiceWithDetail,
  lang: InvoicePdfLang,
): PdfBusinessDocumentSpec & { pageLabels: Partial<PdfLabels> } {
  const L = LABELS[lang];
  const cur = i.currency;
  const isCredit = i.type === 'CUSTOMER_CREDIT_NOTE';
  const fields: { label: string; value: string }[] = [];
  if (!isCredit && i.dueDate) fields.push({ label: L.dueDate, value: i.dueDate.toISOString().slice(0, 10) });
  if (i.salesOrder) fields.push({ label: L.order, value: i.salesOrder.number });
  if (i.originalInvoice) fields.push({ label: L.originalInvoice, value: i.originalInvoice.number });
  if (i.status === 'CANCELLED') fields.push({ label: L.status, value: L.cancelled });
  if (i.status === 'DRAFT') fields.push({ label: L.status, value: L.draft });

  // Lines are printed after their own discount: subtotal - document discount + tax = total
  const docDiscount = i.subtotal.sub(i.total.sub(i.taxTotal));
  const totals: { label: string; value: string; bold?: boolean }[] = [{ label: L.subtotal, value: `${fmt(i.subtotal)} ${cur}` }];
  if (docDiscount.gt(0)) totals.push({ label: L.discountTotal, value: `-${fmt(docDiscount)} ${cur}` });
  totals.push({ label: L.taxTotal, value: `${fmt(i.taxTotal)} ${cur}` });
  totals.push({ label: L.grandTotal, value: `${fmt(i.total)} ${cur}`, bold: true });
  if (!isCredit && i.amountPaid.gt(0)) {
    totals.push({ label: L.paid, value: `${fmt(i.amountPaid)} ${cur}` });
    totals.push({ label: L.due, value: `${fmt(i.total.sub(i.amountPaid))} ${cur}`, bold: true });
  }

  const c = i.customer!;
  return {
    title: isCredit ? L.creditNote : L.invoice,
    number: i.number,
    date: i.issueDate.toISOString().slice(0, 10),
    numberLabel: L.number,
    dateLabel: L.date,
    fields,
    partner: {
      label: L.customer,
      name: c.name,
      lines: [
        c.code,
        ...(c.address ? c.address.split(/\r?\n/) : []),
        c.taxId ? `${L.taxId}: ${c.taxId}` : null,
        [c.phone, c.email].filter(Boolean).join('  ·  ') || null,
      ],
    },
    columns: [
      { key: 'sku', header: L.sku, width: 1.3 },
      { key: 'name', header: L.description, width: 3.3 },
      { key: 'qty', header: L.qty, width: 0.9, align: 'right' },
      { key: 'unit', header: L.unit, width: 0.7 },
      { key: 'price', header: L.price, width: 1.3, align: 'right' },
      { key: 'disc', header: L.discount, width: 0.8, align: 'right' },
      { key: 'tax', header: L.tax, width: 0.8, align: 'right' },
      { key: 'total', header: L.total, width: 1.4, align: 'right' },
    ],
    rows: i.lines.map((l) => ({
      sku: l.product?.sku ?? '',
      name: l.description,
      qty: qty(l.quantity),
      unit: l.salesOrderLine?.unit.code ?? '',
      price: fmt(l.unitPrice, 2),
      disc: l.discountPct.gt(0) ? l.discountPct.toFixed(2) : '',
      tax: l.taxRate.toFixed(2),
      total: fmt(l.lineSubtotal),
    })),
    totals,
    notesLabel: L.notes,
    notes: i.notes,
    pageLabels: { page: L.page, taxId: L.taxId },
  };
}
