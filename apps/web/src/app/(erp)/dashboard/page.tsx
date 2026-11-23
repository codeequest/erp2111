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
  TrendingUp,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  NAVIGATION,
  type ErpModuleKey,
  type LowStockSummary,
  type PermissionCode,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useLocale, useT, type TKey } from '@/i18n/provider';
import { DIRECTIONAL_ITEM_ICONS, ITEM_ICONS, MODULE_COLORS, MODULE_ICONS } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { KpiCard } from '@/components/ui/kpi-card';

type DashKey = TKey<'dashboard'>;

interface Kpi {
  key: 'salesToday' | 'salesMonth' | 'lowStock' | 'unpaidInvoices';
  module: ErpModuleKey;
  /** Module that will provide the value (for the "not built yet" hint). */
  source: ErpModuleKey;
  icon: LucideIcon;
  permission: PermissionCode;
}

// Values come from GET /api/v1/dashboard/summary once the Dashboard module is built.
const KPIS: Kpi[] = [
  { key: 'salesToday', module: 'sales', source: 'sales', icon: TrendingUp, permission: 'sales.order.read' },
  { key: 'salesMonth', module: 'sales', source: 'sales', icon: CircleDollarSign, permission: 'sales.order.read' },
  { key: 'lowStock', module: 'inventory', source: 'inventory', icon: TriangleAlert, permission: 'inventory.stock.read' },
  { key: 'unpaidInvoices', module: 'invoicing', source: 'invoicing', icon: Receipt, permission: 'invoicing.invoice.read' },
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
  const f = useFormat();
  const { locale } = useLocale();

  const modules = NAVIGATION.filter((m) => m.key !== 'dashboard')
    .map((m) => ({ ...m, items: m.items.filter((i) => can(i.permission)) }))
    .filter((m) => m.items.length > 0);
  const kpis = KPIS.filter((k) => can(k.permission));
  const actions = QUICK_ACTIONS.filter((a) => can(a.permission));
  const firstName = user?.fullName.split(' ')[0] ?? '';

  const showLowStock = can('inventory.stock.read') && can('dashboard.summary.view');
  const [lowStock, setLowStock] = useState<LowStockSummary | null>(null);
  const [lowStockLoading, setLowStockLoading] = useState(showLowStock);
  useEffect(() => {
    if (!showLowStock) return;
    setLowStockLoading(true);
    api<LowStockSummary>('/dashboard/low-stock')
      .then(setLowStock)
      .catch(() => setLowStock(null))
      .finally(() => setLowStockLoading(false));
  }, [showLowStock]);

  const moduleLabel = (key: ErpModuleKey) => tn.raw(`modules.${key}.label`);

  function lowStockHint(data: LowStockSummary) {
    if (data.count === 0) return t('kpis.lowStockNone');
    const names = data.items
      .slice(0, 2)
      .map((i) => i.name)
      .join(', ');
    const rest = data.count - Math.min(2, data.items.length);
    return rest > 0 ? t('kpis.lowStockMore', { names, count: rest }) : names;
  }

  // Sentence-case date ("lundi 23 novembre 2026" → "Lundi 23 novembre 2026").
  const today = f.date(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const todayLabel = today.charAt(0).toLocaleUpperCase(locale) + today.slice(1);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-8">
      <div>
        <div aria-hidden className="mb-2 h-1 w-10 rounded-full bg-mod-dashboard" />
        <h1 className="text-2xl font-semibold text-slate-900">{t('welcome', { name: firstName })}</h1>
        <p className="mt-1 text-sm text-slate-500">{todayLabel}</p>
      </div>

      {kpis.length > 0 && (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((kpi) => {
            const label = t(`kpis.${kpi.key}`);
            if (kpi.key === 'lowStock' && showLowStock && (lowStock || lowStockLoading)) {
              return (
                <KpiCard
                  key={kpi.key}
                  module={kpi.module}
                  icon={kpi.icon}
                  label={label}
                  loading={lowStockLoading}
                  value={lowStock ? f.number(lowStock.count) : ''}
                  alert={(lowStock?.count ?? 0) > 0}
                  hint={lowStock ? lowStockHint(lowStock) : undefined}
                  href="/inventory/products?lowStock=1"
                />
              );
            }
            return (
              <KpiCard
                key={kpi.key}
                module={kpi.module}
                icon={kpi.icon}
                label={label}
                value="—"
                muted
                hint={t('kpis.pendingHint', { module: moduleLabel(kpi.source) })}
              />
            );
          })}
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
