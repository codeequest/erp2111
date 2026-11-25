'use client';

import { useEffect, useState } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import clsx from 'clsx';
import type { CustomerListItem, Paginated } from '@erp/shared';
import { Alert, Button, Card, DataTable, EmptyState, Field, Input, Pagination, Select, type DataTableColumn } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { readQuery, useDeliveryError } from './ui';

/**
 * Filterable, paginated list shared by delivery notes and customer returns:
 * search, customer, date range, and ?salesOrderId= from the order / delivery pages.
 */
export function DocList<T extends { id: string; salesOrder: { number: string } | null }>({
  endpoint,
  columns,
  searchPlaceholder,
  caption,
  emptyIcon,
  emptyTitle,
  emptyBody,
  emptyAction,
  onRowClick,
  onTotal,
}: {
  endpoint: string;
  columns: DataTableColumn<T>[];
  searchPlaceholder: string;
  caption: string;
  emptyIcon: React.ComponentProps<typeof EmptyState>['icon'];
  emptyTitle: string;
  emptyBody: string;
  emptyAction?: React.ReactNode;
  onRowClick: (row: T) => void;
  onTotal: (total: number) => void;
}) {
  const t = useT('deliveries');
  const tc = useT('common');
  const errorText = useDeliveryError();
  const { can } = useAuth();
  const canReadCustomers = can('sales.customer.read');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [salesOrderId, setSalesOrderId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [data, setData] = useState<Paginated<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setSalesOrderId(readQuery('salesOrderId') ?? '');
    setCustomerId(readQuery('customerId') ?? '');
  }, []);

  useEffect(() => {
    if (!canReadCustomers) return;
    api<Paginated<CustomerListItem>>('/sales/customers?status=all&pageSize=100')
      .then((r) => setCustomers(r.items))
      .catch(() => setCustomers([]));
  }, [canReadCustomers]);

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
    if (customerId) params.set('customerId', customerId);
    if (salesOrderId) params.set('salesOrderId', salesOrderId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    setLoading(true);
    api<Paginated<T>>(`${endpoint}?${params}`)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
        onTotal(r.total);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // onTotal is a state setter from the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, search, customerId, salesOrderId, from, to, page, pageSize, errorText, reload]);

  const filtered = Boolean(search || customerId || salesOrderId || from || to);
  const resetPage = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };
  const orderNumber = salesOrderId ? data?.items[0]?.salesOrder?.number : undefined;

  return (
    <>
      <Card>
        <div className="p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="dn-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="dn-filters"
          className={clsx('flex-col gap-3 p-4 md:flex md:flex-row md:flex-wrap md:items-end', filtersOpen ? 'flex' : 'hidden')}
        >
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={searchPlaceholder}
                className="ps-9"
              />
            </div>
          </Field>
          {canReadCustomers && (
            <Field label={t('deliveries.fields.customer')} className="w-full md:w-56">
              <Select value={customerId} onChange={(e) => resetPage(setCustomerId)(e.target.value)}>
                <option value="">{t('allCustomers')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t('from')} className="w-full md:w-44">
            <Input type="date" value={from} max={to || undefined} onChange={(e) => resetPage(setFrom)(e.target.value)} />
          </Field>
          <Field label={t('to')} className="w-full md:w-44">
            <Input type="date" value={to} min={from || undefined} onChange={(e) => resetPage(setTo)(e.target.value)} />
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setCustomerId('');
                setSalesOrderId('');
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

      {salesOrderId && (
        <Alert
          tone="info"
          action={
            <Button variant="secondary" size="sm" onClick={() => resetPage(setSalesOrderId)('')}>
              {t('showAll')}
            </Button>
          }
        >
          {t('filteredByOrder', { number: orderNumber ?? '…' })}
        </Alert>
      )}

      {error && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" size="sm" onClick={() => setReload((n) => n + 1)}>
              {tc('actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      <Card className="overflow-hidden">
        <DataTable
          caption={caption}
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          onRowClick={onRowClick}
          empty={
            filtered ? (
              <EmptyState icon={emptyIcon} module="sales" title={tc('table.emptyFiltered')} />
            ) : (
              <EmptyState icon={emptyIcon} module="sales" title={emptyTitle} description={emptyBody} action={emptyAction} />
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
    </>
  );
}
