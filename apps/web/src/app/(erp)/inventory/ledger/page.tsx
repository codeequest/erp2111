'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Download, ScrollText, Search, SlidersHorizontal, X } from 'lucide-react';
import { STOCK_MOVE_TYPES, type StockMovePage, type StockMoveRow, type StockMoveTypeCode } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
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
import {
  MoveTypeBadge,
  ProductPicker,
  useStockErrorText,
  useWarehouses,
  type PickedProduct,
} from '@/components/stock/stock-ui';

export default function StockLedgerPage() {
  const t = useT('stock');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useStockErrorText();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');
  const warehouses = useWarehouses();

  const [product, setProduct] = useState<Pick<PickedProduct, 'productId' | 'sku' | 'name'> | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [type, setType] = useState<StockMoveTypeCode | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [refInput, setRefInput] = useState('');
  const [reference, setReference] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<StockMovePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Links from the levels screen: ?productId=&warehouseId=
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const pid = q.get('productId');
    if (pid) setProduct({ productId: pid, sku: '', name: '' });
    if (q.get('warehouseId')) setWarehouseId(q.get('warehouseId')!);
    const ty = q.get('type') as StockMoveTypeCode | null;
    if (ty && (STOCK_MOVE_TYPES as readonly string[]).includes(ty)) setType(ty);
    if (q.get('reference')) {
      setRefInput(q.get('reference')!);
      setReference(q.get('reference')!);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      setReference(refInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [refInput]);

  const filterParams = useMemo(() => {
    const p = new URLSearchParams();
    if (product) p.set('productId', product.productId);
    if (warehouseId) p.set('warehouseId', warehouseId);
    if (type) p.set('type', type);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    if (reference) p.set('reference', reference);
    return p;
  }, [product, warehouseId, type, from, to, reference]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const p = new URLSearchParams(filterParams);
    p.set('page', String(page));
    p.set('pageSize', String(pageSize));
    setLoading(true);
    api<StockMovePage>(`/inventory/stock/moves?${p}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        // Product chosen from a link: fill its label from the first row.
        const first = res.items[0];
        if (first) {
          setProduct((cur) =>
            cur && !cur.sku && cur.productId === first.productId
              ? { productId: first.productId, sku: first.sku, name: first.productName }
              : cur,
          );
        }
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [filterParams, page, pageSize, errorText, ready]);

  async function exportXlsx() {
    setExporting(true);
    try {
      await apiDownload(`/inventory/stock/moves/export?${filterParams}`, 'stock-ledger.xlsx');
      toast.success(tc('toast.exported'));
    } catch (e) {
      toast.error(t('exportFailed'), errorText(e));
    } finally {
      setExporting(false);
    }
  }

  function resetFilters() {
    setProduct(null);
    setWarehouseId('');
    setType('');
    setFrom('');
    setTo('');
    setRefInput('');
    setReference('');
    setPage(1);
  }

  const filtered = Boolean(product || warehouseId || type || from || to || reference);

  const columns: DataTableColumn<StockMoveRow>[] = [
    {
      key: 'date',
      header: t('fields.date'),
      cell: (m) => <span className="whitespace-nowrap tabular-nums text-slate-600">{f.dateTime(m.createdAt)}</span>,
    },
    { key: 'type', header: t('fields.type'), cell: (m) => <MoveTypeBadge type={m.type} /> },
    {
      key: 'reference',
      header: t('fields.reference'),
      cell: (m) =>
        m.reference ? (
          <span dir="ltr" className="font-mono text-xs">
            {m.reference}
          </span>
        ) : (
          '—'
        ),
    },
    {
      key: 'product',
      header: t('fields.product'),
      cell: (m) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-slate-900">{m.productName}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {m.sku}
          </div>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: t('fields.warehouse'),
      cell: (m) => <span dir="ltr">{m.warehouseCode}</span>,
    },
    {
      key: 'quantity',
      header: t('fields.quantity'),
      align: 'end',
      cell: (m) => {
        const out = m.quantity.startsWith('-');
        return (
          <span className={clsx('tabular-nums font-medium', out ? 'text-red-700' : 'text-emerald-700')}>
            <span className="sr-only">{out ? t('ledger.out') : t('ledger.in')} </span>
            <span dir="ltr">{out ? '' : '+'}{f.qty(m.quantity)}</span>
          </span>
        );
      },
    },
    {
      key: 'balance',
      header: t('fields.balanceAfter'),
      align: 'end',
      cell: (m) => <span className="tabular-nums">{f.qty(m.balanceAfter)}</span>,
    },
    ...(canSeeCost
      ? ([
          {
            key: 'unitCost',
            header: t('fields.unitCost'),
            align: 'end',
            className: 'hidden lg:table-cell',
            cell: (m) => <span className="tabular-nums text-slate-600">{f.money(m.unitCost)}</span>,
          },
          {
            key: 'value',
            header: t('fields.value'),
            align: 'end',
            className: 'hidden md:table-cell',
            cell: (m) => <span className="tabular-nums">{f.money(m.value)}</span>,
          },
        ] satisfies DataTableColumn<StockMoveRow>[])
      : []),
    {
      key: 'reason',
      header: t('fields.reason'),
      className: 'hidden xl:table-cell',
      cell: (m) => <span className="text-slate-600">{m.reason ?? '—'}</span>,
    },
    {
      key: 'user',
      header: t('fields.user'),
      className: 'hidden xl:table-cell',
      cell: (m) => <span className="text-slate-600">{m.createdBy ?? '—'}</span>,
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('levels.title'), href: '/inventory/stock' }, { label: t('ledger.title') }]}
        title={t('ledger.title')}
        subtitle={data ? t('ledger.count', { count: data.total }) : t('ledger.subtitle')}
        actions={
          <Button variant="secondary" icon={Download} loading={exporting} onClick={exportXlsx}>
            {t('exportXlsx')}
          </Button>
        }
      />

      <Card>
        <div className="flex items-center justify-between gap-3 p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="ledger-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="ledger-filters"
          className={clsx(
            'flex-col gap-3 p-4 md:flex md:flex-row md:flex-wrap md:items-end',
            filtersOpen ? 'flex' : 'hidden',
          )}
        >
          <Field label={t('fields.product')} className="w-full md:w-72">
            {product ? (
              <div className="flex h-11 items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 ps-3 pe-1 text-sm pointer-fine:h-10">
                <span className="min-w-0 flex-1 truncate">
                  {product.name || product.productId}
                  {product.sku && (
                    <span dir="ltr" className="ms-2 font-mono text-xs text-slate-500">
                      {product.sku}
                    </span>
                  )}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  icon={X}
                  aria-label={tc('actions.clear')}
                  onClick={() => {
                    setProduct(null);
                    setPage(1);
                  }}
                />
              </div>
            ) : (
              <ProductPicker
                label={t('fields.product')}
                onPick={(p) => {
                  setProduct(p);
                  setPage(1);
                }}
              />
            )}
          </Field>
          <Field label={t('fields.warehouse')} className="w-full md:w-44">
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
                  {w.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('fields.type')} className="w-full md:w-44">
            <Select
              value={type}
              onChange={(e) => {
                setType(e.target.value as StockMoveTypeCode | '');
                setPage(1);
              }}
            >
              <option value="">{t('filters.allTypes')}</option>
              {STOCK_MOVE_TYPES.map((ty) => (
                <option key={ty} value={ty}>
                  {t(`types.${ty}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('filters.fromDate')} className="w-full md:w-40">
            <Input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label={t('filters.toDate')} className="w-full md:w-40">
            <Input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label={t('fields.reference')} className="w-full md:w-44">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              />
              <Input
                type="search"
                dir="ltr"
                value={refInput}
                onChange={(e) => setRefInput(e.target.value)}
                placeholder={t('filters.referencePlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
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
          rowKey={(m) => m.id}
          loading={loading && !data}
          caption={t('ledger.title')}
          empty={
            <EmptyState
              icon={ScrollText}
              module="inventory"
              title={filtered ? tc('table.emptyFiltered') : t('ledger.emptyTitle')}
              description={filtered ? undefined : t('ledger.emptyBody')}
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
