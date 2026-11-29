'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ArrowRight,
  CircleDollarSign,
  ClipboardList,
  FileText,
  Package,
  Receipt,
  ReceiptText,
  TrendingUp,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { NAVIGATION, type DashboardSummary, type ErpModuleKey, type PermissionCode } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useLocale, useT, type TKey } from '@/i18n/provider';
import { DIRECTIONAL_ITEM_ICONS, ITEM_ICONS, MODULE_COLORS, MODULE_ICONS } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { KpiCard } from '@/components/ui/kpi-card';
import { SalesChart } from '@/components/reports/sales-chart';

type DashKey = TKey<'dashboard'>;

type KpiKey = 'salesToday' | 'salesMonth' | 'receivables' | 'payables' | 'lowStock';

interface Kpi {
  key: KpiKey;
  module: ErpModuleKey;
  icon: LucideIcon;
  /** Module permission that makes the figure appear in GET /dashboard/summary */
  permission: PermissionCode;
  href?: string;
}

const KPIS: Kpi[] = [
  { key: 'salesToday', module: 'sales', icon: TrendingUp, permission: 'invoicing.invoice.read', href: '/invoicing/invoices' },
  { key: 'salesMonth', module: 'sales', icon: CircleDollarSign, permission: 'invoicing.invoice.read', href: '/invoicing/invoices' },
  { key: 'receivables', module: 'invoicing', icon: Receipt, permission: 'invoicing.invoice.read', href: '/invoicing/invoices' },
  { key: 'payables', module: 'purchasing', icon: ReceiptText, permission: 'invoicing.bill.read', href: '/invoicing/bills' },
  { key: 'lowStock', module: 'inventory', icon: TriangleAlert, permission: 'inventory.stock.read', href: '/inventory/products?lowStock=1' },
];

interface QuickAction {
  label: DashKey;
  href: string;
  icon: LucideIcon;
  permission: PermissionCode;
}

const QUICK_ACTIONS: QuickAction[] = [
  { label: 'quickActions.newQuotation', href: '/sales/quotations/new', icon: FileText, permission: 'sales.order.write' },
  { label: 'quickActions.newPurchaseOrder', href: '/purchasing/orders/new', icon: ClipboardList, permission: 'purchasing.order.write' },
  { label: 'quickActions.newProduct', href: '/inventory/products/new', icon: Package, permission: 'inventory.product.write' },
  { label: 'quickActions.recordPayment', href: '/invoicing/payments/new', icon: Wallet, permission: 'invoicing.payment.record' },
];

export default function DashboardPage() {
  const { user, can } = useAuth();
  const t = useT('dashboard');
  const tn = useT('nav');
  const tabTitle = tn('modules.dashboard.label');
  // No PageHeader on this page: set the browser tab title here ("Tableau de bord · ERP").
  useEffect(() => {
    document.title = `${tabTitle} · ERP`;
  }, [tabTitle]);
  const f = useFormat();
  const { locale } = useLocale();

  const modules = NAVIGATION.filter((m) => m.key !== 'dashboard')
    .map((m) => ({ ...m, items: m.items.filter((i) => can(i.permission)) }))
    .filter((m) => m.items.length > 0);
  const kpis = KPIS.filter((k) => can(k.permission));
  const actions = QUICK_ACTIONS.filter((a) => can(a.permission));
  const firstName = user?.fullName.split(' ')[0] ?? '';

  const canSummary = can('dashboard.summary.view');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(canSummary);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!canSummary) return;
    setLoading(true);
    api<DashboardSummary>('/dashboard/summary')
      .then((s) => {
        setSummary(s);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, [canSummary]);

  const currency = summary?.currency ?? 'USD';
  const money = (v: string) => f.currency(v, currency);

  /** % change, one decimal; undefined when there is no base to compare to. */
  function delta(now?: string, before?: string) {
    const a = Number(now);
    const b = Number(before);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return undefined;
    return Math.round(((a - b) / Math.abs(b)) * 1000) / 10;
  }

  function lowStockHint(data: NonNullable<DashboardSummary['lowStock']>) {
    if (data.count === 0) return t('kpis.lowStockNone');
    const names = data.items
      .slice(0, 2)
      .map((i) => i.name)
      .join(', ');
    const rest = data.count - Math.min(2, data.items.length);
    return rest > 0 ? t('kpis.lowStockMore', { names, count: rest }) : names;
  }

  function kpiCard(kpi: Kpi) {
    const props = { module: kpi.module, icon: kpi.icon, label: t(`kpis.${kpi.key}`), href: kpi.href };
    if (loading) return <KpiCard key={kpi.key} {...props} value="" loading />;
    const s = failed ? null : summary;
    const unavailable = (
      <KpiCard key={kpi.key} {...props} href={undefined} value="—" muted hint={t('kpis.unavailable')} />
    );
    if (!s) return unavailable;
    switch (kpi.key) {
      case 'salesToday':
        return s.salesToday == null ? unavailable : (
          <KpiCard key={kpi.key} {...props} value={money(s.salesToday)} hint={t('kpis.salesTodayHint')} />
        );
      case 'salesMonth':
        return s.salesMonth == null ? unavailable : (
          <KpiCard
            key={kpi.key}
            {...props}
            value={money(s.salesMonth)}
            delta={delta(s.salesMonth, s.salesPrevMonthToDate)}
            hint={t('kpis.salesTodayHint')}
          />
        );
      case 'receivables':
        return s.receivables == null ? unavailable : (
          <KpiCard
            key={kpi.key}
            {...props}
            value={money(s.receivables.amount)}
            hint={t('kpis.openInvoices', { count: s.receivables.count })}
          />
        );
      case 'payables':
        return s.payables == null ? unavailable : (
          <KpiCard
            key={kpi.key}
            {...props}
            value={money(s.payables.amount)}
            hint={t('kpis.openBills', { count: s.payables.count })}
          />
        );
      case 'lowStock':
        return s.lowStock == null ? unavailable : (
          <KpiCard
            key={kpi.key}
            {...props}
            value={f.number(s.lowStock.count)}
            alert={s.lowStock.count > 0}
            hint={lowStockHint(s.lowStock)}
          />
        );
    }
  }

  // Sentence-case date ("lundi 23 novembre 2026" → "Lundi 23 novembre 2026").
  const today = f.date(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const todayLabel = today.charAt(0).toLocaleUpperCase(locale) + today.slice(1);
  const showSales = canSummary && can('invoicing.invoice.read');
  const showAlerts = canSummary && can('inventory.stock.read');
  const canReports = can('dashboard.reports.view');
  const moduleLabel = (key: ErpModuleKey) => tn.raw(`modules.${key}.label`);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-8">
      <div>
        <div aria-hidden className="mb-2 h-1 w-10 rounded-full bg-mod-dashboard" />
        <h1 className="text-2xl font-semibold text-slate-900">{t('welcome', { name: firstName })}</h1>
        <p className="mt-1 text-sm text-slate-500">{todayLabel}</p>
      </div>

      {canSummary && kpis.length > 0 && (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">{kpis.map((kpi) => kpiCard(kpi))}</section>
      )}

      {(showSales || showAlerts) && (
        <section className={clsx('grid gap-6', showSales && showAlerts && 'lg:grid-cols-3')}>
          {showSales && (
            <Card className={clsx(showAlerts && 'lg:col-span-2')}>
              <CardHeader
                title={t('sales.title')}
                description={t('sales.description')}
                actions={
                  canReports ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      href="/reports?tab=sales-over-time"
                      icon={ArrowRight}
                      iconClassName="rtl:rotate-180"
                    >
                      {t('sales.viewReports')}
                    </Button>
                  ) : undefined
                }
              />
              <div className="p-4 md:p-5">
                {loading || !summary?.salesByDay ? (
                  <div
                    className="h-56 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none"
                    aria-busy={loading || undefined}
                  />
                ) : (
                  <SalesChart
                    points={summary.salesByDay}
                    granularity="day"
                    currency={currency}
                    from={summary.salesByDay[0]?.period ?? summary.today}
                    to={summary.today}
                    height={240}
                  />
                )}
              </div>
            </Card>
          )}
          {showAlerts && (
            <Card>
              <CardHeader
                title={t('alerts.title')}
                description={t('alerts.description')}
                actions={
                  <Button
                    variant="ghost"
                    size="sm"
                    href={canReports ? '/reports?tab=low-stock' : '/inventory/products?lowStock=1'}
                  >
                    {t('alerts.viewAll')}
                  </Button>
                }
              />
              {loading ? (
                <div className="space-y-3 p-4" aria-busy="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-10 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
                  ))}
                </div>
              ) : !summary?.lowStock?.items.length ? (
                <p className="p-5 text-sm text-slate-500">{t('alerts.none')}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {summary.lowStock.items.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={`/inventory/products/${a.id}`}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus md:px-5"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-800">
                          <TriangleAlert aria-hidden className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">{a.name}</span>
                          <span className="block text-xs text-slate-500">
                            <span dir="ltr">{a.sku}</span> ·{' '}
                            {a.lastMoveAt ? t('alerts.lastMove', { date: f.date(a.lastMoveAt) }) : t('alerts.never')}
                          </span>
                        </span>
                        <span className="shrink-0 text-end text-sm font-medium text-amber-800 tabular-nums">
                          {t('alerts.level', { stock: f.qty(a.stockOnHand), min: f.qty(a.minStock), unit: a.unitCode })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </section>
      )}

      {actions.length > 0 && (
        <section aria-labelledby="dash-actions">
          <h2
            id="dash-actions"
            className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase rtl:tracking-normal rtl:normal-case"
          >
            {t('quickActions.title')}
          </h2>
          <div className="flex flex-wrap gap-3">
            {actions.map((a) => (
              <Button key={a.href} href={a.href} icon={a.icon}>
                {t(a.label)}
              </Button>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="dash-modules">
        <h2
          id="dash-modules"
          className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase rtl:tracking-normal rtl:normal-case"
        >
          {t('modules.title')}
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {modules.map((m) => {
            const Icon = MODULE_ICONS[m.key];
            const color = MODULE_COLORS[m.key];
            return (
              <div
                key={m.key}
                className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div aria-hidden className={clsx('absolute inset-x-0 top-0 h-1', color.bg)} />
                <div className="flex items-center gap-3">
                  <div className={clsx('grid size-10 shrink-0 place-items-center rounded-lg', color.soft, color.strong)}>
                    <Icon aria-hidden className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-900">{moduleLabel(m.key)}</h3>
                    <p className="text-xs text-slate-500">{tn.raw(`modules.${m.key}.description`)}</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                  {m.items.map((item) => {
                    const ItemIcon = ITEM_ICONS[item.key];
                    return (
                      <Link
                        key={item.key}
                        href={item.href}
                        className="group flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:border-slate-300 hover:bg-slate-50 pointer-fine:min-h-9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        {ItemIcon && (
                          <ItemIcon
                            aria-hidden
                            className={clsx(
                              'size-4 shrink-0 text-slate-400 group-hover:text-slate-600',
                              DIRECTIONAL_ITEM_ICONS.has(item.key) && 'rtl:rotate-180',
                            )}
                          />
                        )}
                        <span className="min-w-0 leading-tight">
                          {tn.raw(`items.${item.key}.label`, undefined, item.label)}
                        </span>
                        <ArrowRight
                          aria-hidden
                          className="ms-auto size-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100 rtl:rotate-180"
                        />
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
