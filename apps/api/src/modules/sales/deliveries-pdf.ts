import type { PdfBusinessDocumentSpec, PdfLabels } from '../../core/services/pdf.service';
import type { DeliveryWithDetail } from './deliveries.service';
import { toBase } from './deliveries-rules';
import type { PdfLang } from './sales-pdf';

const LABELS = {
  en: {
    title: 'DELIVERY NOTE',
    number: 'No.',
    date: 'Date',
    order: 'Sales order',
    warehouse: 'Warehouse',
    customer: 'Deliver to',
    sku: 'SKU',
    product: 'Product',
    qty: 'Qty',
    unit: 'Unit',
    baseQty: 'Base qty',
    notes: 'Notes',
    page: 'Page',
    taxId: 'Tax ID',
    received: 'Received by (name, date, signature)',
  },
  fr: {
    title: 'BON DE LIVRAISON',
    number: 'N°',
    date: 'Date',
    order: 'Commande',
    warehouse: 'Entrepôt',
    customer: 'Livrer à',
    sku: 'Réf.',
    product: 'Produit',
    qty: 'Qté',
    unit: 'Unité',
    baseQty: 'Qté unité de base',
    notes: 'Notes',
    page: 'Page',
    taxId: 'N° fiscal',
    received: 'Reçu par (nom, date, signature)',
  },
  ar: {
    title: 'سند تسليم',
    number: 'الرقم',
    date: 'التاريخ',
    order: 'طلب العميل',
    warehouse: 'المستودع',
    customer: 'التسليم إلى',
    sku: 'المرجع',
    product: 'المنتج',
    qty: 'الكمية',
    unit: 'الوحدة',
    baseQty: 'الكمية بالوحدة الأساسية',
    notes: 'ملاحظات',
    page: 'صفحة',
    taxId: 'المعرف الجبائي',
    received: 'استلمه (الاسم، التاريخ، الإمضاء)',
  },
} as const;

const qty = (v: { toDecimalPlaces(n: number): { toString(): string } }) => v.toDecimalPlaces(4).toString();

/** Delivery note: quantities only, no prices. Arabic prints right to left. */
export function buildDeliveryPdf(
  d: DeliveryWithDetail,
  lang: PdfLang,
): PdfBusinessDocumentSpec & { pageLabels: Partial<PdfLabels> } {
  const L = LABELS[lang];
  const c = d.salesOrder.customer;
  const notes = [d.notes, `${L.received}:\n\n______________________________`].filter(Boolean).join('\n\n');
  return {
    title: L.title,
    number: d.number,
    date: d.deliveredAt.toISOString().slice(0, 10),
    numberLabel: L.number,
    dateLabel: L.date,
    fields: [
      { label: L.order, value: d.salesOrder.number },
      { label: L.warehouse, value: d.warehouse.code },
    ],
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
      { key: 'sku', header: L.sku, width: 1.5 },
      { key: 'name', header: L.product, width: 3.8 },
      { key: 'qty', header: L.qty, width: 1, align: 'right' },
      { key: 'unit', header: L.unit, width: 0.9 },
      ...(d.lines.some((l) => !l.salesOrderLine.unitFactor.eq(1))
        ? [{ key: 'base', header: L.baseQty, width: 1.4, align: 'right' as const }]
        : []),
    ],
    rows: d.lines.map((l) => {
      const factor = l.salesOrderLine.unitFactor;
      return {
        sku: l.product.sku,
        name: l.product.name,
        qty: qty(l.quantity),
        unit: l.salesOrderLine.unit.code,
        base: factor.eq(1) ? '' : `${qty(toBase(l.quantity, factor))} ${l.product.baseUnit.code}`,
      };
    }),
    notesLabel: L.notes,
    notes,
    pageLabels: { page: L.page, taxId: L.taxId },
  };
}
