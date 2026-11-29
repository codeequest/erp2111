import type { PoStatus } from '@erp/shared';

/** Labels printed on the purchase order PDF (the PDF font is Latin-only: no Arabic). */
export interface PoPdfLabels {
  title: string;
  number: string;
  date: string;
  status: string;
  statuses: Record<PoStatus, string>;
  expectedDate: string;
  deliverTo: string;
  paymentTerms: string;
  days: (n: number) => string;
  supplier: string;
  taxId: string;
  sku: string;
  description: string;
  unit: string;
  qty: string;
  unitPrice: string;
  discount: string;
  tax: string;
  lineTotal: string;
  subtotal: string;
  taxTotal: string;
  total: string;
  notes: string;
  page: string;
}

export const PO_PDF_LABELS: Record<'en' | 'fr' | 'ar', PoPdfLabels> = {
  en: {
    title: 'PURCHASE ORDER',
    number: 'No.',
    date: 'Date',
    status: 'Status',
    statuses: {
      DRAFT: 'Draft',
      CONFIRMED: 'Confirmed',
      PARTIALLY_RECEIVED: 'Partially received',
      RECEIVED: 'Received',
      CANCELLED: 'Cancelled',
    },
    expectedDate: 'Expected',
    deliverTo: 'Deliver to',
    paymentTerms: 'Payment terms',
    days: (n) => `${n} days`,
    supplier: 'Supplier',
    taxId: 'Tax ID',
    sku: 'SKU',
    description: 'Description',
    unit: 'Unit',
    qty: 'Qty',
    unitPrice: 'Unit price',
    discount: 'Disc.',
    tax: 'Tax',
    lineTotal: 'Amount excl. tax',
    subtotal: 'Total excl. tax',
    taxTotal: 'Tax',
    total: 'Total incl. tax',
    notes: 'Notes',
    page: 'Page',
  },
  fr: {
    title: 'BON DE COMMANDE',
    number: 'N°',
    date: 'Date',
    status: 'Statut',
    statuses: {
      DRAFT: 'Brouillon',
      CONFIRMED: 'Confirmé',
      PARTIALLY_RECEIVED: 'Partiellement reçu',
      RECEIVED: 'Reçu',
      CANCELLED: 'Annulé',
    },
    expectedDate: 'Livraison prévue',
    deliverTo: 'Livrer à',
    paymentTerms: 'Conditions de paiement',
    days: (n) => `${n} jours`,
    supplier: 'Fournisseur',
    taxId: 'Matricule fiscal',
    sku: 'Réf.',
    description: 'Désignation',
    unit: 'Unité',
    qty: 'Qté',
    unitPrice: 'Prix unitaire',
    discount: 'Rem.',
    tax: 'TVA',
    lineTotal: 'Montant HT',
    subtotal: 'Total HT',
    taxTotal: 'TVA',
    total: 'Total TTC',
    notes: 'Notes',
    page: 'Page',
  },
  ar: {
    title: 'أمر شراء',
    number: 'الرقم',
    date: 'التاريخ',
    status: 'الحالة',
    statuses: {
      DRAFT: 'مسودة',
      CONFIRMED: 'مؤكد',
      PARTIALLY_RECEIVED: 'مستلم جزئيًا',
      RECEIVED: 'مستلم',
      CANCELLED: 'ملغى',
    },
    expectedDate: 'التسليم المتوقع',
    deliverTo: 'التسليم إلى',
    paymentTerms: 'شروط الدفع',
    days: (n) => `${n} يوم`,
    supplier: 'المورد',
    taxId: 'المعرف الجبائي',
    sku: 'المرجع',
    description: 'البيان',
    unit: 'الوحدة',
    qty: 'الكمية',
    unitPrice: 'سعر الوحدة',
    discount: 'الخصم',
    tax: 'الضريبة',
    lineTotal: 'المبلغ دون ضريبة',
    subtotal: 'المجموع دون ضريبة',
    taxTotal: 'الضريبة',
    total: 'المجموع شامل الضريبة',
    notes: 'ملاحظات',
    page: 'صفحة',
  },
};
