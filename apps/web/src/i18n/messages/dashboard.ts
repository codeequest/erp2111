import { defineMessages } from '../define';

/** Dashboard (overview) page. */
export default defineMessages({
  en: {
    title: 'Dashboard',
    welcome: 'Welcome back, {name}',
    kpis: {
      salesToday: 'Sales today',
      salesMonth: 'Sales this month',
      lowStock: 'Low-stock items',
      unpaidInvoices: 'Unpaid invoices',
      pendingHint: 'Available once the {module} module is built',
      lowStockNone: 'Every product is above its minimum',
      lowStockMore_one: '{names} and {count} more',
      lowStockMore_other: '{names} and {count} more',
    },
    quickActions: {
      title: 'Quick actions',
      newQuotation: 'New quotation',
      newPurchaseOrder: 'New purchase order',
      newProduct: 'New product',
      recordPayment: 'Record payment',
    },
    modules: {
      title: 'Modules',
      open: 'Open {name}',
    },
  },
  fr: {
    title: 'Tableau de bord',
    welcome: 'Bon retour, {name}',
    kpis: {
      salesToday: "Ventes du jour",
      salesMonth: 'Ventes du mois',
      lowStock: 'Articles en stock bas',
      unpaidInvoices: 'Factures impayées',
      pendingHint: 'Disponible quand le module {module} sera construit',
      lowStockNone: 'Tous les produits sont au-dessus de leur minimum',
      lowStockMore_one: '{names} et {count} autre',
      lowStockMore_other: '{names} et {count} autres',
    },
    quickActions: {
      title: 'Actions rapides',
      newQuotation: 'Nouveau devis',
      newPurchaseOrder: 'Nouveau bon de commande',
      newProduct: 'Nouveau produit',
      recordPayment: 'Enregistrer un paiement',
    },
    modules: {
      title: 'Modules',
      open: 'Ouvrir {name}',
    },
  },
  ar: {
    title: 'لوحة التحكم',
    welcome: 'مرحبًا بعودتك، {name}',
    kpis: {
      salesToday: 'مبيعات اليوم',
      salesMonth: 'مبيعات هذا الشهر',
      lowStock: 'أصناف بمخزون منخفض',
      unpaidInvoices: 'فواتير غير مدفوعة',
      pendingHint: 'متاح بعد إنجاز وحدة {module}',
      lowStockNone: 'جميع المنتجات فوق حدها الأدنى',
      lowStockMore_one: '{names} وصنف آخر',
      lowStockMore_two: '{names} وصنفان آخران',
      lowStockMore_few: '{names} و{count} أصناف أخرى',
      lowStockMore_many: '{names} و{count} صنفًا آخر',
      lowStockMore_other: '{names} و{count} صنف آخر',
    },
    quickActions: {
      title: 'إجراءات سريعة',
      newQuotation: 'عرض سعر جديد',
      newPurchaseOrder: 'أمر شراء جديد',
      newProduct: 'منتج جديد',
      recordPayment: 'تسجيل دفعة',
    },
    modules: {
      title: 'الوحدات',
      open: 'فتح {name}',
    },
  },
});
