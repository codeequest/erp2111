/**
 * Excel sheets of the reports (pure: data → WorkbookSheet). Headers in en / fr / ar.
 */
import type {
  ReportLowStock,
  ReportProfitByCategory,
  ReportProfitByProduct,
  ReportSalesOverTime,
  ReportTopProducts,
} from '@erp/shared';
import { D } from '../../common/document-totals';
import type { CellInput, WorkbookColumn, WorkbookSheet } from '../../common/excel';

export type ExportLang = 'en' | 'fr' | 'ar';

const H = {
  en: {
    sku: 'SKU', product: 'Product', unit: 'Unit', quantity: 'Quantity sold', revenue: 'Revenue (excl. tax)',
    cost: 'Cost', profit: 'Profit', margin: 'Margin %', category: 'Category', products: 'Products',
    noCategory: 'No category', total: 'Total', day: 'Day', month: 'Month', invoices: 'Invoices',
    stock: 'Stock on hand', minStock: 'Minimum stock', shortage: 'Shortage', lastMove: 'Last move',
    topProducts: 'Top products', profitByProduct: 'Profit by product', profitByCategory: 'Profit by category',
    salesOverTime: 'Sales over time', lowStock: 'Low stock',
  },
  fr: {
    sku: 'Référence', product: 'Produit', unit: 'Unité', quantity: 'Quantité vendue', revenue: 'CA HT',
    cost: 'Coût', profit: 'Bénéfice', margin: 'Marge %', category: 'Catégorie', products: 'Produits',
    noCategory: 'Sans catégorie', total: 'Total', day: 'Jour', month: 'Mois', invoices: 'Factures',
    stock: 'Stock disponible', minStock: 'Stock minimum', shortage: 'Manque', lastMove: 'Dernier mouvement',
    topProducts: 'Meilleures ventes', profitByProduct: 'Bénéfice par produit', profitByCategory: 'Bénéfice par catégorie',
    salesOverTime: 'Ventes dans le temps', lowStock: 'Stock bas',
  },
  ar: {
    sku: 'الرمز', product: 'المنتج', unit: 'الوحدة', quantity: 'الكمية المباعة', revenue: 'رقم الأعمال دون ضريبة',
    cost: 'التكلفة', profit: 'الربح', margin: 'الهامش %', category: 'الفئة', products: 'المنتجات',
    noCategory: 'بدون فئة', total: 'المجموع', day: 'اليوم', month: 'الشهر', invoices: 'الفواتير',
    stock: 'المخزون المتاح', minStock: 'الحد الأدنى للمخزون', shortage: 'النقص', lastMove: 'آخر حركة',
    topProducts: 'الأكثر مبيعًا', profitByProduct: 'الربح حسب المنتج', profitByCategory: 'الربح حسب الفئة',
    salesOverTime: 'المبيعات عبر الزمن', lowStock: 'مخزون منخفض',
  },
} as const;

type Label = keyof (typeof H)['en'];

const MONEY = '#,##0.00';
const QTY = '#,##0.####';
const PCT = '0.00';

const num = (v: string | null | undefined): CellInput => (v == null ? null : D(v));

function col(lang: ExportLang, key: string, label: Label, numFmt?: string, width?: number): WorkbookColumn {
  return { header: H[lang][label], key, numFmt, width };
}

function profitColumns(lang: ExportLang): WorkbookColumn[] {
  return [
    col(lang, 'revenue', 'revenue', MONEY, 18),
    col(lang, 'cost', 'cost', MONEY, 16),
    col(lang, 'profit', 'profit', MONEY, 16),
    col(lang, 'marginPct', 'margin', PCT, 12),
  ];
}

export function topProductsSheet(data: ReportTopProducts, lang: ExportLang): WorkbookSheet {
  return {
    name: H[lang].topProducts,
    columns: [
      col(lang, 'sku', 'sku', undefined, 16),
      col(lang, 'name', 'product', undefined, 36),
      col(lang, 'unit', 'unit'),
      col(lang, 'quantity', 'quantity', QTY, 16),
      col(lang, 'revenue', 'revenue', MONEY, 18),
    ],
    rows: data.rows.map((r) => ({
      sku: r.sku, name: r.name, unit: r.unitCode, quantity: num(r.quantity), revenue: num(r.revenue),
    })),
  };
}

export function profitByProductSheet(data: ReportProfitByProduct, lang: ExportLang): WorkbookSheet {
  const t = data.totals;
  return {
    name: H[lang].profitByProduct,
    columns: [
      col(lang, 'sku', 'sku', undefined, 16),
      col(lang, 'name', 'product', undefined, 36),
      col(lang, 'category', 'category', undefined, 20),
      col(lang, 'quantity', 'quantity', QTY, 16),
      ...profitColumns(lang),
    ],
    rows: [
      ...data.rows.map((r) => ({
        sku: r.sku, name: r.name, category: r.categoryName ?? H[lang].noCategory, quantity: num(r.quantity),
        revenue: num(r.revenue), cost: num(r.cost), profit: num(r.profit), marginPct: num(r.marginPct),
      })),
      { sku: H[lang].total, revenue: num(t.revenue), cost: num(t.cost), profit: num(t.profit), marginPct: num(t.marginPct) },
    ],
  };
}

export function profitByCategorySheet(data: ReportProfitByCategory, lang: ExportLang): WorkbookSheet {
  const t = data.totals;
  return {
    name: H[lang].profitByCategory,
    columns: [
      col(lang, 'category', 'category', undefined, 28),
      col(lang, 'products', 'products', '0'),
      ...profitColumns(lang),
    ],
    rows: [
      ...data.rows.map((r) => ({
        category: r.categoryName ?? H[lang].noCategory, products: r.productCount,
        revenue: num(r.revenue), cost: num(r.cost), profit: num(r.profit), marginPct: num(r.marginPct),
      })),
      { category: H[lang].total, revenue: num(t.revenue), cost: num(t.cost), profit: num(t.profit), marginPct: num(t.marginPct) },
    ],
  };
}

export function salesOverTimeSheet(data: ReportSalesOverTime, lang: ExportLang): WorkbookSheet {
  return {
    name: H[lang].salesOverTime,
    columns: [
      col(lang, 'period', data.granularity === 'day' ? 'day' : 'month', undefined, 14),
      col(lang, 'invoices', 'invoices', '0'),
      col(lang, 'revenue', 'revenue', MONEY, 18),
    ],
    rows: [
      ...data.points.map((p) => ({ period: p.period, invoices: p.invoiceCount, revenue: num(p.revenue) })),
      { period: H[lang].total, revenue: num(data.total) },
    ],
  };
}

export function lowStockSheet(data: ReportLowStock, lang: ExportLang): WorkbookSheet {
  return {
    name: H[lang].lowStock,
    columns: [
      col(lang, 'sku', 'sku', undefined, 16),
      col(lang, 'name', 'product', undefined, 36),
      col(lang, 'unit', 'unit'),
      col(lang, 'stock', 'stock', QTY, 16),
      col(lang, 'minStock', 'minStock', QTY, 16),
      col(lang, 'shortage', 'shortage', QTY, 14),
      col(lang, 'lastMove', 'lastMove', 'yyyy-mm-dd hh:mm', 20),
    ],
    rows: data.rows.map((r) => ({
      sku: r.sku, name: r.name, unit: r.unitCode, stock: num(r.stockOnHand), minStock: num(r.minStock),
      shortage: D(r.minStock).sub(D(r.stockOnHand)), lastMove: r.lastMoveAt ? new Date(r.lastMoveAt) : null,
    })),
  };
}
