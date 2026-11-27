import { Prisma } from '@prisma/client';
import type { PdfBusinessDocumentSpec, PdfLabels } from '../../core/services/pdf.service';
import type { OrderWithDetail } from './sales-orders.service';

/** Arabic prints right to left with the embedded Arabic font (PdfService rtl). */
export type PdfLang = 'en' | 'fr' | 'ar';

const LABELS = {
  en: {
    quotation: 'QUOTATION',
    order: 'SALES ORDER',
    number: 'No.',
    date: 'Date',
    validUntil: 'Valid until',
    quotationNo: 'Quotation',
    warehouse: 'Warehouse',
    status: 'Status',
    customer: 'Customer',
    taxId: 'Tax ID',
    sku: 'SKU',
    product: 'Product',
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
    notes: 'Notes',
    page: 'Page',
    cancelled: 'CANCELLED',
  },
  fr: {
    quotation: 'DEVIS',
    order: 'COMMANDE CLIENT',
    number: 'N°',
    date: 'Date',
    validUntil: "Valable jusqu'au",
    quotationNo: 'Devis',
    warehouse: 'Entrepôt',
    status: 'Statut',
    customer: 'Client',
    taxId: 'N° fiscal',
    sku: 'Réf.',
    product: 'Produit',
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
    notes: 'Notes',
    page: 'Page',
    cancelled: 'ANNULÉ',
  },
  ar: {
    quotation: 'عرض سعر',
    order: 'طلب عميل',
    number: 'الرقم',
    date: 'التاريخ',
    validUntil: 'صالح حتى',
    quotationNo: 'عرض السعر',
    warehouse: 'المستودع',
    status: 'الحالة',
    customer: 'العميل',
    taxId: 'المعرف الجبائي',
    sku: 'المرجع',
    product: 'المنتج',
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
    notes: 'ملاحظات',
    page: 'صفحة',
    cancelled: 'ملغى',
  },
} as const;

const fmt = (v: Prisma.Decimal, dp = 2) => v.toFixed(dp).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const qty = (v: Prisma.Decimal) => v.toDecimalPlaces(4).toString();

export function buildSalesOrderPdf(
  o: OrderWithDetail,
  currency: string,
  lang: PdfLang,
): PdfBusinessDocumentSpec & { pageLabels: Partial<PdfLabels> } {
  const L = LABELS[lang];
  const isQuotation = !o.confirmedAt;
  const fields: { label: string; value: string }[] = [];
  if (isQuotation && o.validUntil) fields.push({ label: L.validUntil, value: o.validUntil.toISOString().slice(0, 10) });
  if (!isQuotation && o.quotationNo) fields.push({ label: L.quotationNo, value: o.quotationNo });
  fields.push({ label: L.warehouse, value: o.warehouse.code });
  if (o.status === 'CANCELLED') fields.push({ label: L.status, value: L.cancelled });

  // Gross (before any discount) - discounts + tax = total
  const totals: { label: string; value: string; bold?: boolean }[] = [{ label: L.subtotal, value: `${fmt(o.total.sub(o.taxTotal).add(o.discountTotal))} ${currency}` }];
  if (o.discountTotal.gt(0)) totals.push({ label: L.discountTotal, value: `-${fmt(o.discountTotal)} ${currency}` });
  totals.push({ label: L.taxTotal, value: `${fmt(o.taxTotal)} ${currency}` });

  return {
    title: isQuotation ? L.quotation : L.order,
    number: o.number,
    date: o.orderDate.toISOString().slice(0, 10),
    numberLabel: L.number,
    dateLabel: L.date,
    fields,
    partner: {
      label: L.customer,
      name: o.customer.name,
      lines: [
        o.customer.code,
        ...(o.customer.address ? o.customer.address.split(/\r?\n/) : []),
        o.customer.taxId ? `${L.taxId}: ${o.customer.taxId}` : null,
        [o.customer.phone, o.customer.email].filter(Boolean).join('  ·  ') || null,
      ],
    },
    columns: [
      { key: 'sku', header: L.sku, width: 1.4 },
      { key: 'name', header: L.product, width: 3.2 },
      { key: 'qty', header: L.qty, width: 0.9, align: 'right' },
      { key: 'unit', header: L.unit, width: 0.8 },
      { key: 'price', header: L.price, width: 1.3, align: 'right' },
      { key: 'disc', header: L.discount, width: 0.8, align: 'right' },
      { key: 'tax', header: L.tax, width: 0.8, align: 'right' },
      { key: 'total', header: L.total, width: 1.4, align: 'right' },
    ],
    rows: o.lines.map((l) => ({
      sku: l.product.sku,
      name: l.product.name,
      qty: qty(l.quantity),
      unit: l.unit.code,
      price: fmt(l.unitPrice, 2),
      disc: l.discountPct.gt(0) ? l.discountPct.toFixed(2) : '',
      tax: l.taxRate.toFixed(2),
      total: fmt(l.lineTotal),
    })),
    totals: [...totals, { label: L.grandTotal, value: `${fmt(o.total)} ${currency}`, bold: true }],
    notesLabel: L.notes,
    notes: o.notes,
    pageLabels: { page: L.page, taxId: L.taxId },
  };
}
