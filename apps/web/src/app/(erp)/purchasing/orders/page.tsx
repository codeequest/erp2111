'use client';

import { useEffect, useState } from 'react';
import { ClipboardList, PackagePlus, Plus, Search, SlidersHorizontal } from 'lucide-react';
import clsx from 'clsx';
import {
  PO_STATUSES,
  type Paginated,
  type PoListItem,
  type PoStatus,
  type SupplierListItem,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
} from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PoTable } from '@/components/purchasing/po-table';
import { usePurchasingError } from '@/components/purchasing/ui';

export default function PurchaseOrdersPage() {
  const t = useT('purchasing');
  const tc = useT('common');
  const errorText = usePurchasingError();
  const { can } = useAuth();
  const canWrite = can('purchasing.order.write');
  const canReadSuppliers = can('purchasing.supplier.read');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PoStatus | ''>('');
  const [supplierId, setSupplierId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const [data, setData] = useState<Paginated<PoListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The supplier page links here with ?supplierId=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const s = q.get('supplierId');
    if (s) setSupplierId(s);
    const st = q.get('status');
    if (st && (PO_STATUSES as readonly string[]).includes(st)) setStatus(st as PoStatus);
  }, []);

  useEffect(() => {
    if (!canReadSuppliers) return;
    api<Paginated<SupplierListItem>>('/purchasing/suppliers?status=all&pageSize=100')
      .then((r) => setSuppliers(r.items))
      .catch(() => setSuppliers([]));
  }, [canReadSuppliers]);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (supplierId) params.set('supplierId', supplierId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    setLoading(true);
    api<Paginated<PoListItem>>(`/purchasing/orders?${params}`)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [search, status, supplierId, from, to, page, pageSize, errorText]);

  const filtered = Boolean(search || status || supplierId || from || to);
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[{ label: t('orders.title') }]}
        title={t('orders.title')}
        subtitle={data ? t('orders.count', { count: data.total }) : t('orders.subtitle')}
        actions={
          canWrite && (
            <>
              <Button variant="secondary" icon={PackagePlus} href="/purchasing/suggestions">
                {t('suggestions.title')}
              </Button>
              <Button icon={Plus} href="/purchasing/orders/new">
                {t('orders.new')}
              </Button>
            </>
          )
        }
      />

      <Card>
        <div className="p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="po-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="po-filters"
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
                placeholder={t('orders.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-48">
            <Select value={status} onChange={(e) => resetPage(setStatus)(e.target.value as PoStatus | '')}>
              <option value="">{t('orders.allStatuses')}</option>
              {PO_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`orders.statuses.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          {canReadSuppliers && (
            <Field label={t('orders.fields.supplier')} className="w-full md:w-56">
              <Select value={supplierId} onChange={(e) => resetPage(setSupplierId)(e.target.value)}>
                <option value="">{t('orders.allSuppliers')}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t('orders.from')} className="w-full md:w-44">
            <Input type="date" value={from} onChange={(e) => resetPage(setFrom)(e.target.value)} />
          </Field>
          <Field label={t('orders.to')} className="w-full md:w-44">
            <Input type="date" value={to} onChange={(e) => resetPage(setTo)(e.target.value)} />
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setStatus('');
                setSupplierId('');
                setFrom('');
                setTo('');
                setPage(1);
              }}
            >
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        <PoTable
          rows={data?.items ?? []}
          loading={loading && !data}
          empty={
            filtered ? (
              <EmptyState icon={ClipboardList} module="purchasing" title={tc('table.emptyFiltered')} />
            ) : (
              <EmptyState
                icon={ClipboardList}
                module="purchasing"
                title={t('orders.emptyTitle')}
                description={t('orders.emptyBody')}
                action={
                  canWrite && (
                    <Button icon={Plus} href="/purchasing/orders/new">
                      {t('orders.new')}
                    </Button>
                  )
                }
              />
            )
          }
        />
        {data && data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
          />
        )}
      </Card>
    </div>
  );
}
