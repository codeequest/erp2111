'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { ReportKey } from '@erp/shared';
import { Alert, PageHeader, Tabs, useToast } from '@/components/ui';
import { ReportFilters, presetRange, type ReportFilterValue } from '@/components/reports/report-filters';
import {
  LowStockView,
  ProfitByCategoryView,
  ProfitByProductView,
  SalesOverTimeView,
  TopProductsView,
} from '@/components/reports/report-views';
import { useFormat, useLocale, useT } from '@/i18n/provider';
import { api, apiDownload, ApiRequestError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type TabKey = 'top-products' | 'profit-by-product' | 'profit-by-category' | 'sales-over-time' | 'low-stock';

const TAB_LABELS = {
  'top-products': 'tabs.topProducts',
  'profit-by-product': 'tabs.profitByProduct',
  'profit-by-category': 'tabs.profitByCategory',
  'sales-over-time': 'tabs.salesOverTime',
  'low-stock': 'tabs.lowStock',
} as const satisfies Record<ReportKey, string>;

const COST_TABS: TabKey[] = ['profit-by-product', 'profit-by-category'];

export default function ReportsPage() {
  const t = useT('reports');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const canView = can('dashboard.reports.view');
  const canCost = can('inventory.cost.view');

  const tabs = useMemo(
    () => (Object.keys(TAB_LABELS) as TabKey[]).filter((k) => canCost || !COST_TABS.includes(k)),
    [canCost],
  );
  const [wantedTab, setTab] = useState<TabKey>('top-products');
  // A cost tab asked for without the cost permission falls back to the first allowed tab.
  const tab = tabs.includes(wantedTab) ? wantedTab : tabs[0];
  const [filters, setFilters] = useState<ReportFilterValue>(() => ({ ...presetRange('thisMonth'), granularity: 'day' }));
  const [data, setData] = useState<{ key: string; body: unknown } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  // The URL is read once, before the first fetch (which rewrites the URL with the current filters).
  const [urlRead, setUrlRead] = useState(false);

  // Deep link: /reports?tab=low-stock&from=…&to=…&granularity=month
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const wanted = p.get('tab');
    if (wanted && Object.hasOwn(TAB_LABELS, wanted)) setTab(wanted as TabKey);
    const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const from = p.get('from');
    const to = p.get('to');
    const g = p.get('granularity');
    if (isDate(from) || isDate(to) || g) {
      setFilters((cur) => ({
        from: isDate(from) ? from : cur.from,
        to: isDate(to) ? to : cur.to,
        granularity: g === 'month' ? 'month' : 'day',
      }));
    }
    setUrlRead(true);
  }, []);

  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (tab !== 'low-stock') {
      q.set('from', filters.from);
      q.set('to', filters.to);
    }
    if (tab === 'sales-over-time') q.set('granularity', filters.granularity);
    return q;
  }, [tab, filters]);
  const requestKey = `${tab}?${query.toString()}`;

  const errorText = useCallback(
    (e: unknown) => {
      if (e instanceof ApiRequestError) {
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 400) return e.message;
      }
      return t('loadFailed');
    },
    [t, tc],
  );

  useEffect(() => {
    if (!canView || !urlRead) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api<unknown>(`/dashboard/reports/${requestKey}`)
      .then((body) => alive && setData({ key: requestKey, body }))
      .catch((e) => alive && setError(errorText(e)))
      .finally(() => alive && setLoading(false));
    router.replace(`${pathname}?tab=${tab}${tab === 'low-stock' ? '' : `&${query.toString()}`}`, { scroll: false });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, canView, urlRead]);

  async function exportXlsx() {
    setExporting(true);
    try {
      const q = new URLSearchParams(query);
      q.set('lang', locale);
      await apiDownload(`/dashboard/reports/${tab}/export?${q.toString()}`, `${tab}.xlsx`);
    } catch (e) {
      toast.error(t('exportFailed'), errorText(e));
    } finally {
      setExporting(false);
    }
  }

  if (!canView) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="dashboard" breadcrumbs={[{ label: t('title') }]} title={t('title')} />
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      </div>
    );
  }

  const current = data?.key === requestKey ? data.body : null;
  const busy = loading || current == null;
  const period = current as { period?: { from: string; to: string }; currency?: string } | null;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader module="dashboard" breadcrumbs={[{ label: t('title') }]} title={t('title')} subtitle={t('subtitle')} />

      <Tabs
        label={t('tabsLabel')}
        value={tab}
        onChange={(k) => setTab(k as TabKey)}
        items={tabs.map((k) => ({ key: k, label: t(TAB_LABELS[k]) }))}
      >
        <div className="space-y-4">
          <ReportFilters
            value={filters}
            onChange={setFilters}
            dated={tab !== 'low-stock'}
            showGranularity={tab === 'sales-over-time'}
            onExport={exportXlsx}
            exporting={exporting}
            exportDisabled={busy || !!error}
          />
          {!canCost && <p className="text-xs text-slate-500">{t('costHidden')}</p>}
          {error && <Alert tone="error">{error}</Alert>}
          {period?.period && (
            <p className="text-sm text-slate-500">
              {t('period', { from: f.date(period.period.from), to: f.date(period.period.to) })}
              {period.currency && <> · {t('amountsNote', { currency: period.currency })}</>}
            </p>
          )}
          {tab === 'top-products' && <TopProductsView data={current as never} loading={busy && !error} />}
          {tab === 'profit-by-product' && <ProfitByProductView data={current as never} loading={busy && !error} />}
          {tab === 'profit-by-category' && <ProfitByCategoryView data={current as never} loading={busy && !error} />}
          {tab === 'sales-over-time' && <SalesOverTimeView data={current as never} loading={busy && !error} />}
          {tab === 'low-stock' && <LowStockView data={current as never} loading={busy && !error} />}
        </div>
      </Tabs>
    </div>
  );
}
