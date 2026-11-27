'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ChartColumn, TriangleAlert } from 'lucide-react';
import type {
  ReportLowStock,
  ReportProfitByCategory,
  ReportProfitByProduct,
  ReportProfitRow,
  ReportSalesOverTime,
  ReportTopProducts,
} from '@erp/shared';
import { Card, CardHeader, DataTable, EmptyState, type DataTableColumn, type SortState } from '@/components/ui';
import { useFormat, useLocale, useT, type TFunction } from '@/i18n/provider';
import { SalesChart } from './sales-chart';

const linkClass =
  'font-medium text-slate-900 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus rounded';

/** Client-side sort of report rows (numbers compare as numbers). */
function useSorted<T>(rows: T[], initial: SortState, get: (row: T, key: string) => string | number | null) {
  const [sort, setSort] = useState<SortState>(initial);
  const sorted = useMemo(() => {
    const out = [...rows];
    out.sort((a, b) => {
      const va = get(a, sort.key);
      const vb = get(b, sort.key);
      const na = typeof va === 'string' && va !== '' && !Number.isNaN(Number(va)) ? Number(va) : va;
      const nb = typeof vb === 'string' && vb !== '' && !Number.isNaN(Number(vb)) ? Number(vb) : vb;
      let c: number;
      if (na == null && nb == null) c = 0;
      else if (na == null) c = 1;
      else if (nb == null) c = -1;
      else if (typeof na === 'number' && typeof nb === 'number') c = na - nb;
      else c = String(na).localeCompare(String(nb));
      return sort.dir === 'asc' ? c : -c;
    });
    return out;
  }, [rows, sort, get]);
  return { sorted, sort, setSort };
}

const field = <T,>(row: T, key: string) => (row as Record<string, string | number | null>)[key] ?? null;

function SalesEmpty() {
  const t = useT('reports');
  return <EmptyState icon={ChartColumn} module="dashboard" title={t('empty.sales')} description={t('empty.salesHint')} />;
}

function ProductLink({ id, name, sku }: { id: string; name: string; sku: string }) {
  return (
    <div className="min-w-0">
      <Link href={`/inventory/products/${id}`} className={linkClass}>
        {name}
      </Link>
      <div className="text-xs text-slate-500" dir="ltr">
        {sku}
      </div>
    </div>
  );
}

function Signed({ value, currency }: { value: string; currency: string }) {
  const f = useFormat();
  return <span className={clsx(Number(value) < 0 && 'text-red-700')}>{f.currency(value, currency)}</span>;
}

function TotalsRow({ totals, currency, span }: { totals: ReportProfitRow; currency: string; span: number }) {
  const t = useT('reports');
  const f = useFormat();
  const { locale } = useLocale();
  // French typography: non-breaking space before the colon ("CA : 1 200,00").
  const colon = locale === 'fr' ? ' :' : ':';
  return (
    <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-slate-200 bg-slate-50/60 px-4 py-3 text-sm tabular-nums">
      <span className="font-semibold text-slate-900">{t('total')}</span>
      <span>
        {t('cols.revenue')}{colon} <strong>{f.currency(totals.revenue, currency)}</strong>
      </span>
      <span>
        {t('cols.cost')}{colon} <strong>{f.currency(totals.cost, currency)}</strong>
      </span>
      <span>
        {t('cols.profit')}: <strong className={clsx(Number(totals.profit) < 0 && 'text-red-700')}>{f.currency(totals.profit, currency)}</strong>
      </span>
      <span>
        {t('cols.margin')}{colon} <strong>{totals.marginPct == null ? '—' : f.percent(totals.marginPct, true)}</strong>
      </span>
    </div>
  );
}

export function TopProductsView({ data, loading }: { data: ReportTopProducts | null; loading: boolean }) {
  const t = useT('reports');
  const f = useFormat();
  const currency = data?.currency ?? 'USD';
  const { sorted, sort, setSort } = useSorted(data?.rows ?? [], { key: 'revenue', dir: 'desc' }, field);
  const columns: DataTableColumn<ReportTopProducts['rows'][number]>[] = [
    { key: 'name', header: t('cols.product'), sortable: true, cell: (r) => <ProductLink id={r.productId} name={r.name} sku={r.sku} /> },
    { key: 'quantity', header: t('cols.quantity'), sortable: true, align: 'end', cell: (r) => `${f.qty(r.quantity)} ${r.unitCode}` },
    { key: 'revenue', header: t('cols.revenue'), sortable: true, align: 'end', cell: (r) => <Signed value={r.revenue} currency={currency} /> },
  ];
  return (
    <Card>
      <DataTable columns={columns} rows={sorted} rowKey={(r) => r.productId} loading={loading} sort={sort} onSortChange={setSort} empty={<SalesEmpty />} caption={t('tabs.topProducts')} />
    </Card>
  );
}

export function ProfitByProductView({ data, loading }: { data: ReportProfitByProduct | null; loading: boolean }) {
  const t = useT('reports');
  const f = useFormat();
  const currency = data?.currency ?? 'USD';
  const { sorted, sort, setSort } = useSorted(data?.rows ?? [], { key: 'profit', dir: 'desc' }, field);
  const columns: DataTableColumn<ReportProfitByProduct['rows'][number]>[] = [
    { key: 'name', header: t('cols.product'), sortable: true, cell: (r) => <ProductLink id={r.productId} name={r.name} sku={r.sku} /> },
    { key: 'categoryName', header: t('cols.category'), sortable: true, className: 'hidden md:table-cell', cell: (r) => r.categoryName ?? <span className="text-slate-500">{t('noCategory')}</span> },
    { key: 'quantity', header: t('cols.quantity'), sortable: true, align: 'end', className: 'hidden lg:table-cell', cell: (r) => `${f.qty(r.quantity)} ${r.unitCode}` },
    ...profitColumns<ReportProfitByProduct['rows'][number]>(t, f, currency),
  ];
  return (
    <Card>
      <DataTable columns={columns} rows={sorted} rowKey={(r) => r.productId} loading={loading} sort={sort} onSortChange={setSort} empty={<SalesEmpty />} caption={t('tabs.profitByProduct')} />
      {data && data.rows.length > 0 && <TotalsRow totals={data.totals} currency={currency} span={columns.length} />}
    </Card>
  );
}

export function ProfitByCategoryView({ data, loading }: { data: ReportProfitByCategory | null; loading: boolean }) {
  const t = useT('reports');
  const f = useFormat();
  const currency = data?.currency ?? 'USD';
  const { sorted, sort, setSort } = useSorted(data?.rows ?? [], { key: 'profit', dir: 'desc' }, field);
  const columns: DataTableColumn<ReportProfitByCategory['rows'][number]>[] = [
    { key: 'categoryName', header: t('cols.category'), sortable: true, cell: (r) => <span className="font-medium text-slate-900">{r.categoryName ?? t('noCategory')}</span> },
    { key: 'productCount', header: t('cols.products'), sortable: true, align: 'end', className: 'hidden md:table-cell', cell: (r) => f.number(r.productCount) },
    ...profitColumns<ReportProfitByCategory['rows'][number]>(t, f, currency),
  ];
  return (
    <Card>
      <DataTable columns={columns} rows={sorted} rowKey={(r) => r.categoryId ?? 'none'} loading={loading} sort={sort} onSortChange={setSort} empty={<SalesEmpty />} caption={t('tabs.profitByCategory')} />
      {data && data.rows.length > 0 && <TotalsRow totals={data.totals} currency={currency} span={columns.length} />}
    </Card>
  );
}

function profitColumns<R extends ReportProfitRow>(
  t: TFunction<'reports'>,
  f: ReturnType<typeof useFormat>,
  currency: string,
): DataTableColumn<R>[] {
  return [
    { key: 'revenue', header: t('cols.revenue'), sortable: true, align: 'end', cell: (r) => <Signed value={r.revenue} currency={currency} /> },
    { key: 'cost', header: t('cols.cost'), sortable: true, align: 'end', className: 'hidden sm:table-cell', cell: (r) => f.currency(r.cost, currency) },
    { key: 'profit', header: t('cols.profit'), sortable: true, align: 'end', cell: (r) => <Signed value={r.profit} currency={currency} /> },
    { key: 'marginPct', header: t('cols.margin'), sortable: true, align: 'end', cell: (r) => (r.marginPct == null ? '—' : <span className={clsx(Number(r.marginPct) < 0 && 'text-red-700')}>{f.percent(r.marginPct, true)}</span>) },
  ];
}

export function SalesOverTimeView({ data, loading }: { data: ReportSalesOverTime | null; loading: boolean }) {
  const t = useT('reports');
  const f = useFormat();
  const currency = data?.currency ?? 'USD';
  const rows = data?.points ?? [];
  const periodLabel = (p: string) =>
    data?.granularity === 'month'
      ? f.date(`${p}-01T00:00:00`, { month: 'long', year: 'numeric' })
      : f.date(`${p}T00:00:00`, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const columns: DataTableColumn<ReportSalesOverTime['points'][number]>[] = [
    { key: 'period', header: t('cols.period'), cell: (r) => periodLabel(r.period) },
    { key: 'invoiceCount', header: t('cols.invoices'), align: 'end', cell: (r) => f.number(r.invoiceCount) },
    { key: 'revenue', header: t('cols.revenue'), align: 'end', cell: (r) => <Signed value={r.revenue} currency={currency} /> },
  ];
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={t('chart.title')}
          actions={data ? <span className="text-sm font-semibold text-slate-900 tabular-nums">{f.currency(data.total, currency)}</span> : undefined}
        />
        <div className="p-4 md:p-5">
          {loading || !data ? (
            <div className="h-56 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none" aria-busy="true" />
          ) : (
            <SalesChart points={data.points} granularity={data.granularity} currency={currency} from={data.period.from} to={data.period.to} />
          )}
        </div>
      </Card>
      <Card>
        <DataTable columns={columns} rows={rows} rowKey={(r) => r.period} loading={loading} empty={<SalesEmpty />} caption={t('tabs.salesOverTime')} />
      </Card>
    </div>
  );
}

export function LowStockView({ data, loading }: { data: ReportLowStock | null; loading: boolean }) {
  const t = useT('reports');
  const f = useFormat();
  const { sorted, sort, setSort } = useSorted(data?.rows ?? [], { key: 'lastMoveAt', dir: 'desc' }, (r, key) =>
    key === 'shortage' ? Number(r.minStock) - Number(r.stockOnHand) : field(r, key),
  );
  const columns: DataTableColumn<ReportLowStock['rows'][number]>[] = [
    { key: 'name', header: t('cols.product'), sortable: true, cell: (r) => <ProductLink id={r.id} name={r.name} sku={r.sku} /> },
    { key: 'stockOnHand', header: t('cols.stock'), sortable: true, align: 'end', cell: (r) => <span className="font-medium text-amber-800">{f.qty(r.stockOnHand)} {r.unitCode}</span> },
    { key: 'minStock', header: t('cols.minStock'), sortable: true, align: 'end', cell: (r) => `${f.qty(r.minStock)} ${r.unitCode}` },
    { key: 'shortage', header: t('cols.shortage'), sortable: true, align: 'end', className: 'hidden sm:table-cell', cell: (r) => f.qty(String(Number(r.minStock) - Number(r.stockOnHand))) },
    { key: 'lastMoveAt', header: t('cols.lastMove'), sortable: true, className: 'hidden md:table-cell', cell: (r) => (r.lastMoveAt ? f.dateTime(r.lastMoveAt) : '—') },
  ];
  return (
    <Card>
      <DataTable
        columns={columns}
        rows={sorted}
        rowKey={(r) => r.id}
        loading={loading}
        sort={sort}
        onSortChange={setSort}
        empty={<EmptyState icon={TriangleAlert} module="inventory" title={t('empty.lowStock')} description={t('empty.lowStockHint')} />}
        caption={t('tabs.lowStock')}
      />
    </Card>
  );
}
