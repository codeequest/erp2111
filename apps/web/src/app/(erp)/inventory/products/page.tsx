'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  ImageIcon,
  Package,
  Percent,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Tags,
  Upload,
} from 'lucide-react';
import type {
  BarcodeMatch,
  Paginated,
  ProductExportFormat,
  ProductListItem,
  ProductLookups,
  ProductSortField,
  ProductStatusFilter,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  Menu,
  MenuItem,
  PageHeader,
  Pagination,
  Select,
  buttonClasses,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { ApiRequestError, api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { BulkBar } from '@/components/products/bulk-bar';
import { BulkPriceDialog } from '@/components/products/bulk-price-dialog';
import { ActiveBadge, marginClass, useErrorText } from '@/components/products/ui';

const SORTABLE: ProductSortField[] = ['sku', 'name', 'salePrice'];

export default function ProductsPage() {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const { can } = useAuth();
  const router = useRouter();
  const canWrite = can('inventory.product.write');
  const canSeeCost = can('inventory.cost.view');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<ProductStatusFilter>('active');
  const [sort, setSort] = useState<ProductSortField>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [lowStock, setLowStock] = useState(false);
  const [barcode, setBarcode] = useState<'' | 'with' | 'without'>('');
  const [barcodes, setBarcodes] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState<ProductExportFormat | null>(null);
  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [bulkPriceIds, setBulkPriceIds] = useState<string[]>([]);

  const [data, setData] = useState<Paginated<ProductListItem> | null>(null);
  const [lookups, setLookups] = useState<ProductLookups | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The dashboard links here with ?lowStock=1.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('lowStock') === '1') setLowStock(true);
  }, []);

  // Debounce typing so we don't query on every keystroke.
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    api<ProductLookups>('/inventory/products/lookups')
      .then(setLookups)
      .catch(() => setLookups({ categories: [], units: [], taxRates: [] }));
  }, []);

  /** The current filters as query parameters (shared by the list and the export). */
  const filterParams = useMemo(() => {
    const params = new URLSearchParams({ status, sort, order });
    if (search) params.set('search', search);
    if (categoryId) params.set('categoryId', categoryId);
    if (lowStock) params.set('lowStock', 'true');
    if (barcode) params.set('barcode', barcode);
    if (barcodes.trim()) params.set('barcodes', barcodes.trim());
    return params;
  }, [status, sort, order, search, categoryId, lowStock, barcode, barcodes]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(filterParams);
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));

    setLoading(true);
    api<Paginated<ProductListItem>>(`/inventory/products?${params}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        // Selection is per page: forget rows that are no longer shown.
        setSelected((prev) => new Set(res.items.filter((i) => prev.has(i.id)).map((i) => i.id)));
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filterParams, page, pageSize, reloadKey, errorText]);

  async function exportFile(format: ProductExportFormat) {
    setExporting(format);
    try {
      const params = new URLSearchParams(filterParams);
      params.set('format', format);
      await apiDownload(`/inventory/products/export?${params}`, `products.${format}`);
      toast.success(tc('toast.exported'));
    } catch (e) {
      toast.error(t('list.exportFailed'), errorText(e));
    } finally {
      setExporting(null);
    }
  }

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Enter in the search box: if it is a barcode, open that product directly. */
  async function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const code = searchInput.trim();
    if (!/^[0-9A-Za-z-]{4,64}$/.test(code)) return;
    try {
      const match = await api<BarcodeMatch>(
        `/inventory/products/barcode/${encodeURIComponent(code)}`,
      );
      router.push(`/inventory/products/${match.product.id}`);
    } catch (err) {
      if (!(err instanceof ApiRequestError && err.status === 404)) toast.error(errorText(err));
    }
  }

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setCategoryId('');
    setStatus('active');
    setLowStock(false);
    setBarcode('');
    setBarcodes('');
    setPage(1);
  }

  function openBulkPrice(ids: string[]) {
    setBulkPriceIds(ids);
    setBulkPriceOpen(true);
  }

  const filtered = Boolean(
    search || categoryId || status !== 'active' || lowStock || barcode || barcodes,
  );
  const rows = data?.items ?? [];
  const allChecked = rows.length > 0 && rows.every((i) => selected.has(i.id));

  const columns: DataTableColumn<ProductListItem>[] = [
    ...(canWrite
      ? [
          {
            key: 'select',
            width: '3rem',
            header: (
              <input
                type="checkbox"
                aria-label={tc('table.selectAll')}
                checked={allChecked}
                onChange={(e) =>
                  setSelected(e.target.checked ? new Set(rows.map((i) => i.id)) : new Set())
                }
                className="size-4 accent-primary"
              />
            ),
            cell: (p: ProductListItem) => (
              <input
                type="checkbox"
                aria-label={t('list.selectProduct', { name: p.name })}
                checked={selected.has(p.id)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => toggleRow(p.id)}
                className="size-4 accent-primary"
              />
            ),
          },
        ]
      : []),
    {
      key: 'sku',
      header: t('fields.sku'),
      sortable: true,
      cell: (p) => (
        <span dir="ltr" className="font-mono text-xs text-slate-600">
          {p.sku}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('fields.name'),
      sortable: true,
      cell: (p) => (
        <div className="flex items-center gap-3">
          <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-slate-100">
            {p.imageUrl ? (
              <img src={p.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
            ) : (
              <ImageIcon aria-hidden className="size-4 text-slate-300" />
            )}
          </div>
          <div className="min-w-0">
            <Link
              href={`/inventory/products/${p.id}`}
              onClick={(e) => e.stopPropagation()}
              className="rounded font-medium text-slate-900 hover:text-mod-inventory-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {p.name}
            </Link>
            {p.barcode && (
              <div dir="ltr" className="text-start text-xs text-slate-500">
                {p.barcode}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: t('fields.category'),
      className: 'hidden md:table-cell',
      cell: (p) => p.category?.name ?? '—',
    },
    {
      key: 'unit',
      header: t('fields.unit'),
      className: 'hidden lg:table-cell',
      cell: (p) => <span dir="ltr">{p.baseUnit.code}</span>,
    },
    {
      key: 'salePrice',
      header: t('fields.salePrice'),
      sortable: true,
      align: 'end',
      cell: (p) => f.money(p.salePrice),
    },
    ...(canSeeCost
      ? ([
          {
            key: 'cost',
            header: t('fields.cost'),
            align: 'end',
            className: 'hidden md:table-cell',
            cell: (p) => <span className="text-slate-600">{f.money(p.cost)}</span>,
          },
          {
            key: 'profit',
            header: t('fields.profit'),
            align: 'end',
            className: 'hidden xl:table-cell',
            cell: (p) => <span className="text-slate-600">{f.money(p.profit)}</span>,
          },
          {
            key: 'margin',
            header: t('fields.margin'),
            align: 'end',
            cell: (p) => (
              <span className={clsx('font-medium', marginClass(p.marginPercent))}>
                {p.marginPercent == null ? '—' : f.percent(p.marginPercent, true)}
              </span>
            ),
          },
        ] satisfies DataTableColumn<ProductListItem>[])
      : []),
    {
      key: 'onHand',
      header: t('fields.onHand'),
      align: 'end',
      cell: (p) => {
        const low = Number(p.minStock) > 0 && Number(p.stockOnHand) < Number(p.minStock);
        return (
          <span
            // relative: keeps the sr-only text inside the table's scroll box (no page overflow).
            className={clsx('relative', low && 'font-medium text-amber-800')}
            title={low ? t('list.belowMin', { min: f.qty(p.minStock) }) : undefined}
          >
            {low && <AlertTriangle aria-hidden className="me-1 inline size-3.5 align-[-2px]" />}
            {f.qty(p.stockOnHand)}
            {low && <span className="sr-only"> ({t('list.belowMin', { min: f.qty(p.minStock) })})</span>}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: tc('labels.status'),
      className: 'hidden sm:table-cell',
      cell: (p) => <ActiveBadge active={p.isActive} />,
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('title') }]}
        title={t('title')}
        subtitle={data ? t('list.count', { count: data.total }) : t('list.subtitle')}
        actions={
          <>
            <Menu
              label={tc('actions.export')}
              buttonClassName={buttonClasses('secondary', 'md')}
              buttonContent={
                <>
                  <Download aria-hidden className="size-4" />
                  {exporting ? tc('labels.loading') : tc('actions.export')}
                </>
              }
            >
              <MenuItem icon={FileSpreadsheet} onSelect={() => exportFile('xlsx')}>
                {t('list.exportXlsx')}
              </MenuItem>
              <MenuItem icon={FileText} onSelect={() => exportFile('csv')}>
                {t('list.exportCsv')}
              </MenuItem>
            </Menu>
            {canWrite && (
              <Button variant="secondary" icon={Upload} href="/inventory/products/import">
                {tc('actions.import')}
              </Button>
            )}
            <Menu
              label={tc('actions.more')}
              buttonClassName={buttonClasses('secondary', 'md')}
              buttonContent={
                <>
                  <Settings2 aria-hidden className="size-4" />
                  {tc('actions.more')}
                </>
              }
            >
              {canWrite && (
                <MenuItem icon={Percent} onSelect={() => openBulkPrice([])}>
                  {t('bulkPrice.title')}
                </MenuItem>
              )}
              <MenuItem icon={Tags} href="/inventory/products/price-lists">
                {t('priceLists.title')}
              </MenuItem>
              <MenuItem icon={Settings2} href="/inventory/products/setup">
                {t('setup.title')}
              </MenuItem>
            </Menu>
            {canWrite && (
              <Button icon={Plus} href="/inventory/products/new">
                {t('new')}
              </Button>
            )}
          </>
        }
      />

      <Card>
        <div className="flex items-center justify-between gap-3 p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="product-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="product-filters"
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
                onKeyDown={onSearchKey}
                placeholder={t('list.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={t('fields.category')} className="w-full md:w-56">
            <Select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('list.allCategories')}</option>
              {lookups?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {'  '.repeat(c.depth)}
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-40">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as ProductStatusFilter);
                setPage(1);
              }}
            >
              <option value="active">{tc('status.active')}</option>
              <option value="inactive">{tc('status.inactive')}</option>
              <option value="all">{tc('labels.all')}</option>
            </Select>
          </Field>
          <Field label={t('list.barcodeFilter')} className="w-full md:w-44">
            <Select
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value as '' | 'with' | 'without');
                setPage(1);
              }}
            >
              <option value="">{tc('labels.all')}</option>
              <option value="with">{t('list.withBarcode')}</option>
              <option value="without">{t('list.withoutBarcode')}</option>
            </Select>
          </Field>
          <Field label={t('list.barcodeList')} className="w-full md:w-56">
            <Input
              value={barcodes}
              onChange={(e) => {
                setBarcodes(e.target.value);
                setPage(1);
              }}
              placeholder={t('list.barcodeListPlaceholder')}
            />
          </Field>
          <button
            type="button"
            onClick={() => {
              setLowStock(!lowStock);
              setPage(1);
            }}
            aria-pressed={lowStock}
            className={clsx(
              'inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-sm transition pointer-fine:h-10',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
              lowStock
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 text-slate-700 hover:bg-slate-50',
            )}
          >
            <AlertTriangle aria-hidden className="size-4" /> {tc('labels.lowStock')}
          </button>
          {filtered && (
            <Button variant="ghost" onClick={resetFilters}>
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        {canWrite && selected.size > 0 && (
          <BulkBar
            ids={[...selected]}
            categories={lookups?.categories ?? []}
            onClear={() => setSelected(new Set())}
            onChangePrice={() => openBulkPrice([...selected])}
            onDone={(msg) => {
              toast.success(msg);
              setSelected(new Set());
              setReloadKey((k) => k + 1);
            }}
          />
        )}
        <DataTable
          caption={t('title')}
          columns={columns}
          rows={rows}
          rowKey={(p) => p.id}
          loading={loading && !data}
          sort={{ key: sort, dir: order }}
          onSortChange={(s) => {
            if (!SORTABLE.includes(s.key as ProductSortField)) return;
            setSort(s.key as ProductSortField);
            setOrder(s.dir);
            setPage(1);
          }}
          onRowClick={(p) => router.push(`/inventory/products/${p.id}`)}
          empty={
            <EmptyState
              module="inventory"
              icon={Package}
              title={filtered ? tc('table.emptyFiltered') : t('list.emptyTitle')}
              description={filtered ? t('list.emptyFilteredHint') : t('list.emptyHint')}
              action={
                filtered ? (
                  <Button variant="secondary" onClick={resetFilters}>
                    {tc('actions.reset')}
                  </Button>
                ) : (
                  canWrite && (
                    <Button icon={Plus} href="/inventory/products/new">
                      {t('new')}
                    </Button>
                  )
                )
              }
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

      {canWrite && (
        <BulkPriceDialog
          open={bulkPriceOpen}
          onClose={() => setBulkPriceOpen(false)}
          categories={lookups?.categories ?? []}
          selectedIds={bulkPriceIds}
          canSeeCost={canSeeCost}
          onDone={(res) => {
            setBulkPriceOpen(false);
            toast.success(t('bulkPrice.done', { count: res.updated }));
            setSelected(new Set());
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
