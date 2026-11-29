'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { AlertTriangle, Download, Layers, ScrollText, Search, SlidersHorizontal, Upload } from 'lucide-react';
import type { ProductLookups, StockLevelPage, StockLevelRow } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useStockErrorText, useWarehouses } from '@/components/stock/stock-ui';

export default function StockLevelsPage() {
  const t = useT('stock');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useStockErrorText();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');
  const warehouses = useWarehouses();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [lowStock, setLowStock] = useState(false);
  const [includeZero, setIncludeZero] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [categories, setCategories] = useState<ProductLookups['categories']>([]);
  const [data, setData] = useState<StockLevelPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('lowStock') === '1') setLowStock(true);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  // Categories come from the product lookups (needs inventory.product.read; hidden otherwise).
  useEffect(() => {
    if (!can('inventory.product.read')) return;
    api<ProductLookups>('/inventory/products/lookups')
      .then((l) => setCategories(l.categories))
      .catch(() => setCategories([]));
  }, [can]);

  const filterParams = useMemo(() => {
    const p = new URLSearchParams();
    if (search) p.set('search', search);
    if (categoryId) p.set('categoryId', categoryId);
    if (warehouseId) p.set('warehouseId', warehouseId);
    if (lowStock) p.set('lowStock', 'true');
    if (includeZero) p.set('includeZero', 'true');
    return p;
  }, [search, categoryId, warehouseId, lowStock, includeZero]);

  useEffect(() => {
    let cancelled = false;
    const p = new URLSearchParams(filterParams);
    p.set('page', String(page));
    p.set('pageSize', String(pageSize));
    setLoading(true);
    api<StockLevelPage>(`/inventory/stock/levels?${p}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filterParams, page, pageSize, errorText]);

  async function exportXlsx() {
    setExporting(true);
    try {
      await apiDownload(`/inventory/stock/levels/export?${filterParams}`, 'stock-levels.xlsx');
      toast.success(tc('toast.exported'));
    } catch (e) {
      toast.error(t('exportFailed'), errorText(e));
    } finally {
      setExporting(false);
    }
  }

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setCategoryId('');
    setWarehouseId('');
    setLowStock(false);
    setIncludeZero(false);
    setPage(1);
  }

  const filtered = Boolean(search || categoryId || warehouseId || lowStock || includeZero);

  const columns: DataTableColumn<StockLevelRow>[] = [
    {
      key: 'sku',
      header: t('fields.sku'),
      cell: (r) => (
        <span dir="ltr" className="font-mono text-xs text-slate-600">
          {r.sku}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('fields.product'),
      cell: (r) => (
        <Link
          href={`/inventory/ledger?productId=${r.productId}&warehouseId=${r.warehouseId}`}
          className="rounded font-medium text-slate-900 hover:text-mod-inventory-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {r.name}
        </Link>
      ),
    },
    {
      key: 'category',
      header: t('fields.category'),
      className: 'hidden lg:table-cell',
      cell: (r) => r.categoryName ?? '—',
    },
    {
      key: 'warehouse',
      header: t('fields.warehouse'),
      cell: (r) => (
        <span dir="ltr" title={r.warehouseName}>
          {r.warehouseCode}
        </span>
      ),
    },
    {
      key: 'quantity',
      header: t('fields.quantity'),
      align: 'end',
      cell: (r) => (
        <span className={clsx('tabular-nums', r.low && 'font-medium text-amber-800')}>
          {r.low && <AlertTriangle aria-hidden className="me-1 inline size-3.5 align-[-2px]" />}
          {f.qty(r.quantity)} <span dir="ltr" className="text-xs text-slate-500">{r.unitCode}</span>
          {r.low && <span className="sr-only"> ({t('levels.belowMin', { min: f.qty(r.minStock) })})</span>}
        </span>
      ),
    },
    {
      key: 'minStock',
      header: t('fields.minStock'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (r) => <span className="tabular-nums text-slate-600">{f.qty(r.minStock)}</span>,
    },
    ...(canSeeCost
      ? ([
          {
            key: 'averageCost',
            header: t('fields.averageCost'),
            align: 'end',
            className: 'hidden md:table-cell',
            cell: (r) => <span className="tabular-nums text-slate-600">{f.money(r.averageCost)}</span>,
          },
          {
            key: 'value',
            header: t('fields.value'),
            align: 'end',
            cell: (r) => <span className="tabular-nums font-medium">{f.money(r.value)}</span>,
          },
        ] satisfies DataTableColumn<StockLevelRow>[])
      : []),
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('levels.title') }]}
        title={t('levels.title')}
        subtitle={data ? t('levels.count', { count: data.total }) : t('levels.subtitle')}
        actions={
          <>
            <Button variant="secondary" icon={ScrollText} href="/inventory/ledger">
              {t('levels.openLedger')}
            </Button>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={exportXlsx}>
              {t('exportXlsx')}
            </Button>
            {can('inventory.stock.adjust') && (
              <Button variant="secondary" icon={Upload} href="/inventory/stock/opening">
                {t('levels.importOpening')}
              </Button>
            )}
          </>
        }
      />

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="p-4">
            <div className="text-sm font-medium text-slate-500">{t('levels.totalQty')}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
              {f.qty(data.totals.quantity)}
            </div>
          </Card>
          {canSeeCost && data.totals.value !== null && (
            <Card className="p-4">
              <div className="text-sm font-medium text-slate-500">{t('levels.totalValue')}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                {f.money(data.totals.value)}
              </div>
            </Card>
          )}
        </div>
      )}

      <Card>
        <div className="flex items-center justify-between gap-3 p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="stock-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="stock-filters"
          className={clsx(
            'flex-col gap-3 p-4 md:flex md:flex-row md:flex-wrap md:items-end',
            filtersOpen ? 'flex' : 'hidden',
          )}
        >
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('filters.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={t('fields.warehouse')} className="w-full md:w-48">
            <Select
              value={warehouseId}
              onChange={(e) => {
                setWarehouseId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('filters.allWarehouses')}</option>
              {warehouses?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </Select>
          </Field>
          {categories.length > 0 && (
            <Field label={t('fields.category')} className="w-full md:w-56">
              <Select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t('filters.allCategories')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {'  '.repeat(c.depth)}
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex flex-col gap-2 md:pb-2.5">
            <Checkbox
              label={t('filters.lowStock')}
              checked={lowStock}
              onChange={(e) => {
                setLowStock(e.target.checked);
                setPage(1);
              }}
            />
            <Checkbox
              label={t('filters.includeZero')}
              checked={includeZero}
              disabled={lowStock}
              onChange={(e) => {
                setIncludeZero(e.target.checked);
                setPage(1);
              }}
            />
          </div>
          {filtered && (
            <Button variant="ghost" onClick={resetFilters}>
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card>
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => `${r.productId}:${r.warehouseId}`}
          loading={loading && !data}
          caption={t('levels.title')}
          empty={
            <EmptyState
              icon={Layers}
              module="inventory"
              title={filtered ? tc('table.emptyFiltered') : t('levels.emptyTitle')}
              description={filtered ? undefined : t('levels.emptyBody')}
            />
          }
        />
        {data && data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </Card>
    </div>
  );
}
