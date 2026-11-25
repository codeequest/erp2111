/**
 * Labels and layouts of the payment exports (Excel list, statement PDF / Excel, aging Excel).
 * Excel files are written in the requested language; PDFs print Arabic requests in English
 * (the PDF font has no Arabic glyphs).
 */
import type { PaymentAgingReport, PaymentListItem, PaymentStatement } from '@erp/shared';
import type { PdfContext, PdfDoc } from '../../core/services/pdf.service';
import { pdfSafe } from '../../core/services/pdf.service';
import ExcelJS from 'exceljs';
import type { WorkbookSheet } from '../../common/excel';

export type ExportLang = 'en' | 'fr' | 'ar';

const LABELS = {
  en: {
    payments: 'Payments', number: 'Number', direction: 'Direction', in: 'Received', out: 'Paid out',
    method: 'Method', partner: 'Partner', partnerCode: 'Partner code', date: 'Date', reference: 'Reference',
    amount: 'Amount', allocated: 'Allocated', unallocated: 'Unallocated', documents: 'Documents',
    CASH: 'Cash', CARD: 'Card', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', OTHER: 'Other',
    statement: 'Statement', customerStatement: 'CUSTOMER STATEMENT', supplierStatement: 'SUPPLIER STATEMENT',
    customer: 'Customer', supplier: 'Supplier', period: 'Period', currency: 'Currency',
    type: 'Type', INVOICE: 'Invoice', BILL: 'Bill', CREDIT_NOTE: 'Credit note', PAYMENT: 'Payment',
    debit: 'Debit', credit: 'Credit', balance: 'Balance', opening: 'Opening balance', closing: 'Closing balance',
    invoiced: 'Invoiced', credited: 'Credit notes', paid: 'Payments', taxId: 'Tax ID', page: 'Page',
    aging: 'Aging', agingTitle: 'Aging at', d0_30: '0-30 days', d31_60: '31-60 days', d61_90: '61-90 days',
    d90_plus: '90+ days', unapplied: 'Unapplied', total: 'Total', openDocuments: 'Open documents', noEntries: 'No movement in this period.',
  },
  fr: {
    payments: 'Paiements', number: 'Numéro', direction: 'Sens', in: 'Encaissement', out: 'Décaissement',
    method: 'Mode', partner: 'Partenaire', partnerCode: 'Code partenaire', date: 'Date', reference: 'Référence',
    amount: 'Montant', allocated: 'Affecté', unallocated: 'Non affecté', documents: 'Documents',
    CASH: 'Espèces', CARD: 'Carte', BANK_TRANSFER: 'Virement', CHEQUE: 'Chèque', OTHER: 'Autre',
    statement: 'Relevé', customerStatement: 'RELEVÉ CLIENT', supplierStatement: 'RELEVÉ FOURNISSEUR',
    customer: 'Client', supplier: 'Fournisseur', period: 'Période', currency: 'Devise',
    type: 'Type', INVOICE: 'Facture', BILL: 'Facture fournisseur', CREDIT_NOTE: 'Avoir', PAYMENT: 'Paiement',
    debit: 'Débit', credit: 'Crédit', balance: 'Solde', opening: "Solde d'ouverture", closing: 'Solde de clôture',
    invoiced: 'Facturé', credited: 'Avoirs', paid: 'Paiements', taxId: 'N° fiscal', page: 'Page',
    aging: 'Balance âgée', agingTitle: 'Balance âgée au', d0_30: '0-30 jours', d31_60: '31-60 jours', d61_90: '61-90 jours',
    d90_plus: '+90 jours', unapplied: 'Non imputé', total: 'Total', openDocuments: 'Documents ouverts', noEntries: 'Aucun mouvement sur la période.',
  },
  ar: {
    payments: 'المدفوعات', number: 'الرقم', direction: 'الاتجاه', in: 'مقبوضات', out: 'مدفوعات',
    method: 'طريقة الدفع', partner: 'الشريك', partnerCode: 'رمز الشريك', date: 'التاريخ', reference: 'المرجع',
    amount: 'المبلغ', allocated: 'المخصص', unallocated: 'غير المخصص', documents: 'المستندات',
    CASH: 'نقدًا', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك', OTHER: 'أخرى',
    statement: 'كشف حساب', customerStatement: 'كشف حساب عميل', supplierStatement: 'كشف حساب مورد',
    customer: 'العميل', supplier: 'المورد', period: 'الفترة', currency: 'العملة',
    type: 'النوع', INVOICE: 'فاتورة', BILL: 'فاتورة مورد', CREDIT_NOTE: 'إشعار دائن', PAYMENT: 'دفعة',
    debit: 'مدين', credit: 'دائن', balance: 'الرصيد', opening: 'الرصيد الافتتاحي', closing: 'الرصيد الختامي',
    invoiced: 'المفوتر', credited: 'الإشعارات الدائنة', paid: 'المدفوعات', taxId: 'الرقم الضريبي', page: 'صفحة',
    aging: 'أعمار الديون', agingTitle: 'أعمار الديون في', d0_30: '0-30 يومًا', d31_60: '31-60 يومًا', d61_90: '61-90 يومًا',
    d90_plus: 'أكثر من 90 يومًا', unapplied: 'غير مطبق', total: 'الإجمالي', openDocuments: 'المستندات المفتوحة', noEntries: 'لا توجد حركات في هذه الفترة.',
  },
} as const;

export type PaymentLabels = { -readonly [K in keyof (typeof LABELS)['en']]: string };

export function labels(lang: ExportLang = 'en'): PaymentLabels {
  return LABELS[lang] ?? LABELS.en;
}

const MONEY = '#,##0.00';
const DAY = 'yyyy-mm-dd';
const num = (s: string) => Number(s);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

export function paymentsSheet(items: PaymentListItem[], lang: ExportLang): WorkbookSheet {
  const L = labels(lang);
  return {
    name: L.payments,
    columns: [
      { header: L.number, key: 'number', width: 18 },
      { header: L.date, key: 'paidAt', numFmt: DAY, width: 12 },
      { header: L.direction, key: 'direction', width: 14 },
      { header: L.method, key: 'method', width: 16 },
      { header: L.partnerCode, key: 'code', width: 14 },
      { header: L.partner, key: 'partner', width: 30 },
      { header: L.reference, key: 'reference', width: 18 },
      { header: L.amount, key: 'amount', numFmt: MONEY, width: 14 },
      { header: L.allocated, key: 'allocated', numFmt: MONEY, width: 14 },
      { header: L.unallocated, key: 'unallocated', numFmt: MONEY, width: 14 },
      { header: L.documents, key: 'count', width: 10 },
    ],
    rows: items.map((p) => ({
      number: p.number,
      paidAt: day(p.paidAt),
      direction: p.direction === 'IN' ? L.in : L.out,
      method: L[p.method],
      code: p.partner.code,
      partner: p.partner.name,
      reference: p.reference,
      amount: num(p.amount),
      allocated: num(p.allocated),
      unallocated: num(p.unallocated),
      count: p.allocationCount,
    })),
  };
}

/** Payment references start with the method code ("CHEQUE 1234"): print it translated. */
function refLabel(L: PaymentLabels, ref: string | null): string {
  if (!ref) return '';
  const [head, ...rest] = ref.split(' ');
  const t = (L as Record<string, string>)[head];
  return t ? [t, ...rest].join(' ') : ref;
}

function kindLabel(L: PaymentLabels, s: PaymentStatement, kind: string): string {
  if (kind === 'INVOICE') return s.partnerType === 'supplier' ? L.BILL : L.INVOICE;
  return kind === 'CREDIT_NOTE' ? L.CREDIT_NOTE : L.PAYMENT;
}

export function statementSheet(s: PaymentStatement, lang: ExportLang): WorkbookSheet {
  const L = labels(lang);
  return {
    name: `${L.statement} ${s.partner.code}`,
    columns: [
      { header: L.date, key: 'date', numFmt: DAY, width: 12 },
      { header: L.type, key: 'type', width: 18 },
      { header: L.number, key: 'number', width: 18 },
      { header: L.reference, key: 'reference', width: 18 },
      { header: L.debit, key: 'debit', numFmt: MONEY, width: 14 },
      { header: L.credit, key: 'credit', numFmt: MONEY, width: 14 },
      { header: L.balance, key: 'balance', numFmt: MONEY, width: 14 },
    ],
    rows: [
      { date: day(s.dateFrom), type: L.opening, balance: num(s.openingBalance) },
      ...s.entries.map((e) => ({
        date: day(e.date),
        type: kindLabel(L, s, e.kind),
        number: e.number,
        reference: refLabel(L, e.reference) || null,
        debit: num(e.debit) || null,
        credit: num(e.credit) || null,
        balance: num(e.balance),
      })),
      {
        date: day(s.dateTo),
        type: L.closing,
        debit: num(s.totalInvoiced),
        credit: num(s.totalCredited) + num(s.totalPaid),
        balance: num(s.closingBalance),
      },
    ],
  };
}

export function agingSheet(r: PaymentAgingReport, lang: ExportLang): WorkbookSheet {
  const L = labels(lang);
  const money = (k: string, h: string) => ({ header: h, key: k, numFmt: MONEY, width: 14 });
  return {
    name: `${L.aging} ${r.asOf}`,
    columns: [
      { header: L.partnerCode, key: 'code', width: 14 },
      { header: r.partnerType === 'customer' ? L.customer : L.supplier, key: 'name', width: 30 },
      { header: L.openDocuments, key: 'open', width: 12 },
      money('d0_30', L.d0_30),
      money('d31_60', L.d31_60),
      money('d61_90', L.d61_90),
      money('d90_plus', L.d90_plus),
      money('unapplied', L.unapplied),
      money('total', L.total),
    ],
    rows: [
      ...r.rows.map((x) => ({
        code: x.partner.code, name: x.partner.name, open: x.openDocuments,
        d0_30: num(x.d0_30), d31_60: num(x.d31_60), d61_90: num(x.d61_90), d90_plus: num(x.d90_plus),
        unapplied: num(x.unapplied), total: num(x.total),
      })),
      {
        name: L.total, open: r.rows.reduce((a, x) => a + x.openDocuments, 0),
        d0_30: num(r.totals.d0_30), d31_60: num(r.totals.d31_60), d61_90: num(r.totals.d61_90),
        d90_plus: num(r.totals.d90_plus), unapplied: num(r.totals.unapplied), total: num(r.totals.total),
      },
    ],
  };
}

/** Statement body for PdfService.render. Amounts printed with 2 decimals, dates YYYY-MM-DD. */
export function drawStatement(s: PaymentStatement, lang: ExportLang) {
  const L = labels(lang === 'ar' ? 'en' : lang);
  return (doc: PdfDoc, ctx: PdfContext) => {
    const fmt = (v: string) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    doc.font('Helvetica-Bold').fontSize(16).text(s.partnerType === 'customer' ? L.customerStatement : L.supplierStatement, ctx.left, ctx.top);
    doc.font('Helvetica').fontSize(10).moveDown(0.3);
    doc.text(pdfSafe(`${L.period}: ${s.dateFrom} - ${s.dateTo}    ${L.currency}: ${s.currency}`));
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').text(pdfSafe(s.partnerType === 'customer' ? L.customer : L.supplier));
    doc.font('Helvetica').text(pdfSafe(`${s.partner.name} (${s.partner.code})`));
    for (const line of [s.partner.address, s.partner.phone, s.partner.email, s.partner.taxId ? `${L.taxId}: ${s.partner.taxId}` : null]) {
      if (line) doc.text(pdfSafe(line));
    }
    doc.moveDown(1);

    // Text columns are wide enough for "Solde d'ouverture" / "Closing balance"; longer labels and
    // references wrap onto several lines (the row grows) instead of being cut.
    const cols = [
      { h: L.date, w: 0.11, a: 'left' as const },
      { h: L.type, w: 0.19, a: 'left' as const },
      { h: L.number, w: 0.15, a: 'left' as const },
      { h: L.reference, w: 0.22, a: 'left' as const },
      { h: L.debit, w: 0.11, a: 'right' as const },
      { h: L.credit, w: 0.11, a: 'right' as const },
      { h: L.balance, w: 0.11, a: 'right' as const },
    ];
    const widths = cols.map((c) => c.w * ctx.width);
    const row = (cells: string[], bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      const texts = cells.map((c) => pdfSafe(c));
      const textHeight = Math.max(11, ...texts.map((t, i) => (t ? doc.heightOfString(t, { width: widths[i] - 4 }) : 0)));
      ctx.ensureSpace(textHeight + 7);
      const y = doc.y;
      let x = ctx.left;
      texts.forEach((t, i) => {
        doc.text(t, x + 2, y, { width: widths[i] - 4, align: cols[i].a });
        x += widths[i];
      });
      doc.moveTo(ctx.left, y + textHeight + 3).lineTo(ctx.right, y + textHeight + 3).strokeColor('#d0d5dd').lineWidth(0.5).stroke();
      doc.x = ctx.left;
      doc.y = y + textHeight + 7;
    };
    row(cols.map((c) => c.h), true);
    row([s.dateFrom, L.opening, '', '', '', '', fmt(s.openingBalance)], true);
    if (!s.entries.length) row(['', L.noEntries, '', '', '', '', '']);
    for (const e of s.entries) {
      const ref = refLabel(L, e.reference);
      row([
        e.date,
        kindLabel(L, s, e.kind),
        e.number,
        ref,
        Number(e.debit) ? fmt(e.debit) : '',
        Number(e.credit) ? fmt(e.credit) : '',
        fmt(e.balance),
      ]);
    }
    row([s.dateTo, L.closing, '', '', fmt(s.totalInvoiced), fmt(String(Number(s.totalCredited) + Number(s.totalPaid))), fmt(s.closingBalance)], true);

    doc.moveDown(1);
    ctx.ensureSpace(70);
    doc.font('Helvetica').fontSize(10);
    const totals: [string, string][] = [
      [L.opening, s.openingBalance], [L.invoiced, s.totalInvoiced], [L.credited, s.totalCredited], [L.paid, s.totalPaid],
    ];
    for (const [label, v] of totals) doc.text(pdfSafe(`${label}: ${fmt(v)}`), ctx.left, doc.y, { width: ctx.width, align: 'right' });
    doc.font('Helvetica-Bold').text(pdfSafe(`${L.closing}: ${fmt(s.closingBalance)} ${s.currency}`), ctx.left, doc.y, { width: ctx.width, align: 'right' });
  };
}

/**
 * Arabic exports open right-to-left: sets rightToLeft on every sheet of a workbook built by
 * writeWorkbook (keeps its frozen header row). Other languages are returned unchanged.
 */
export async function withSheetDirection(buffer: Buffer, lang: ExportLang): Promise<Buffer> {
  if (lang !== 'ar') return buffer;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  workbook.eachSheet((sheet) => {
    sheet.views = [{ state: 'frozen', ySplit: 1, rightToLeft: true }];
  });
  return Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}
