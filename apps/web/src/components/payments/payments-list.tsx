'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Search, Wallet } from 'lucide-react';
import {
  PAYMENT_METHODS,
  type Paginated,
  type PaymentDirection,
  type PaymentListItem,
  type PaymentMethod,
  type PaymentSortField,
} from '@erp/shared';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  Pagination,
  Select,
  Tabs,
  type DataTableColumn,
  type SortState,
  Button,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { usePaymentError } from './shared';

export interface PaymentFilters {
  direction: PaymentDirection | '';
  method: PaymentMethod | '';
  search: string;
  dateFrom: string;
  dateTo: string;
  sort: SortState;
}

export function filtersToParams(fl: PaymentFilters): URLSearchParams {
  const params = new URLSearchParams({ sort: fl.sort.key, order: fl.sort.dir });
  if (fl.direction) params.set('direction', fl.direction);
  if (fl.method) params.set('method', fl.method);
  if (fl.search) params.set('search', fl.search);
  if (fl.dateFrom) params.set('dateFrom', fl.dateFrom);
  if (fl.dateTo) params.set('dateTo', fl.dateTo);
  return params;
}

export function PaymentsList({
  onTotal,
  onFilters,
}: {
  onTotal?: (total: number) => void;
  onFilters?: (f: PaymentFilters) => void;
}) {
  const t = useT('payments');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const errorText = usePaymentError();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState<PaymentDirection | ''>('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortState>({ key: 'createdAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<Paginated<PaymentListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const filters: PaymentFilters = { direction, method, search, dateFrom, dateTo, sort };
    onFilters?.(filters);
    const params = filtersToParams(filters);
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    setLoading(true);
    api<Paginated<PaymentListItem>>(`/invoicing/payments?${params}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        onTotal?.(res.total);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [direction, method, search, dateFrom, dateTo, sort, page, pageSize, errorText, onTotal, onFilters]);

  const filtered = Boolean(search || method || dateFrom || dateTo);
  const href = (p: PaymentListItem) => `/invoicing/payments/${p.id}`;

  const columns: DataTableColumn<PaymentListItem>[] = [
    {
      key: 'number',
      header: t('list.number'),
      sortable: true,
      cell: (p) => (
        <Link
          href={href(p)}
          onClick={(e) => e.stopPropagation()}
          dir="ltr"
          className="whitespace-nowrap rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {p.number}
        </Link>
      ),
    },
    {
      key: 'paidAt',
      header: t('list.date'),
      sortable: true,
      className: 'hidden sm:table-cell',
      cell: (p) => f.date(p.paidAt),
    },
    {
      key: 'direction',
      header: t('list.direction'),
      className: 'hidden md:table-cell',
      cell: (p) => (
        <span className={p.direction === 'IN' ? 'font-medium text-emerald-700' : 'font-medium text-mod-purchasing-strong'}>
          {t(`direction.${p.direction}`)}
        </span>
      ),
    },
    {
      key: 'partner',
      header: t('list.partner'),
      cell: (p) => (
        <div>
          <div className="text-slate-900">{p.partner.name}</div>
          <div className="text-xs text-slate-500" dir="ltr">{p.partner.code}</div>
        </div>
      ),
    },
    { key: 'method', header: t('list.method'), className: 'hidden md:table-cell', cell: (p) => t(`method.${p.method}`) },
    {
      key: 'reference',
      header: t('list.reference'),
      className: 'hidden lg:table-cell',
      cell: (p) => (p.reference ? <span dir="ltr">{p.reference}</span> : <span className="text-slate-400">—</span>),
    },
    { key: 'documents', header: t('list.documents'), align: 'end', className: 'hidden xl:table-cell', cell: (p) => p.allocationCount },
    {
      key: 'unallocated',
      header: t('list.unallocated'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (p) => (Number(p.unallocated) > 0 ? <span className="text-amber-800">{f.money(p.unallocated)}</span> : <span className="text-slate-400">—</span>),
    },
    {
      key: 'amount',
      header: t('list.amount'),
      sortable: true,
      align: 'end',
      cell: (p) => (
        <span className="font-medium">
          {f.money(p.amount)}
        </span>
      ),
    },
  ];

  function reset() {
    setSearchInput('');
    setSearch('');
    setMethod('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <Tabs
        label={t('list.title')}
        items={[
          { key: '', label: t('list.all') },
          { key: 'IN', label: t('direction.IN') },
          { key: 'OUT', label: t('direction.OUT') },
        ]}
        value={direction}
        onChange={(k) => {
          setDirection(k as PaymentDirection | '');
          setPage(1);
        }}
      />
      <Card>
        <div className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-end">
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('list.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={t('list.method')} className="w-full md:w-48">
            <Select
              value={method}
              onChange={(e) => {
                setMethod(e.target.value as PaymentMethod | '');
                setPage(1);
              }}
            >
              <option value="">{t('list.allMethods')}</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`method.${m}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('list.dateFrom')} className="w-full md:w-40">
            <Input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
          </Field>
          <Field label={t('list.dateTo')} className="w-full md:w-40">
            <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
          </Field>
          {filtered && (
            <Button variant="ghost" onClick={reset}>
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(p) => p.id}
          loading={loading && !data}
          sort={sort}
          onSortChange={(s) => {
            setSort({ key: s.key as PaymentSortField, dir: s.dir });
            setPage(1);
          }}
          onRowClick={(p) => router.push(href(p))}
          empty={
            <EmptyState
              icon={Wallet}
              module="invoicing"
              title={filtered ? tc('table.emptyFiltered') : t('list.emptyTitle')}
              description={filtered ? undefined : t('list.emptyHint')}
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
