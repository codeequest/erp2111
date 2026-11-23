'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, Plus, Search, ShoppingCart } from 'lucide-react';
import type { Paginated, SalesOrderKind, SalesOrderListItem, SalesOrderSortField, SalesOrderStatus } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  Pagination,
  Select,
  type DataTableColumn,
  type SortState,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { SalesStatusBadge, useSalesError } from './shared';

const STATUSES: Record<SalesOrderKind, SalesOrderStatus[]> = {
  quotation: ['QUOTATION', 'CANCELLED'],
  order: ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED'],
};

interface Props {
  /** Undefined = quotations and orders together (customer page) */
  kind?: SalesOrderKind;
  customerId?: string;
  /** No filters, small page (embedded in another page) */
  compact?: boolean;
  onTotal?: (total: number) => void;
}

export function OrdersList({ kind, customerId, compact, onTotal }: Props) {
  const t = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const errorText = useSalesError();
  const { can } = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<SalesOrderStatus | ''>('');
  const [sort, setSort] = useState<SortState>({ key: 'createdAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(compact ? 10 : 25);
  const [data, setData] = useState<Paginated<SalesOrderListItem> | null>(null);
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
    const params = new URLSearchParams({
      sort: sort.key,
      order: sort.dir,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (kind) params.set('kind', kind);
    if (customerId) params.set('customerId', customerId);
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    setLoading(true);
    api<Paginated<SalesOrderListItem>>(`/sales/orders?${params}`)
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
  }, [kind, customerId, search, status, sort, page, pageSize, errorText, onTotal]);

  const href = (o: SalesOrderListItem) =>
    o.confirmedAt ? `/sales/orders/${o.id}` : `/sales/quotations/${o.id}`;
  const filtered = Boolean(search || status);

  const columns: DataTableColumn<SalesOrderListItem>[] = [
    {
      key: 'number',
      header: t('list.number'),
      sortable: true,
      cell: (o) => (
        <div>
          <Link
            href={href(o)}
            onClick={(e) => e.stopPropagation()}
            dir="ltr"
            className="rounded font-medium text-slate-900 hover:text-mod-sales-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {o.number}
          </Link>
          {o.confirmedAt && o.quotationNo && (
            <div dir="ltr" className="text-start text-xs text-slate-500">
              {o.quotationNo}
            </div>
          )}
        </div>
      ),
    },
    ...(customerId
      ? []
      : [
          {
            key: 'customer',
            header: t('list.customer'),
            cell: (o: SalesOrderListItem) => o.customer.name,
          },
        ]),
    {
      key: 'orderDate',
      header: t('list.date'),
      sortable: true,
      className: 'hidden sm:table-cell',
      cell: (o) => f.date(o.orderDate),
    },
    ...(kind === 'quotation'
      ? [
          {
            key: 'validUntil',
            header: t('list.validUntil'),
            className: 'hidden lg:table-cell',
            cell: (o: SalesOrderListItem) => f.date(o.validUntil),
          },
        ]
      : []),
    {
      key: 'warehouse',
      header: t('list.warehouse'),
      className: 'hidden lg:table-cell',
      cell: (o) => <span dir="ltr">{o.warehouse.code}</span>,
    },
    {
      key: 'total',
      header: tc('labels.total'),
      sortable: true,
      align: 'end',
      cell: (o) => <span className="font-medium">{f.money(o.total)}</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      cell: (o) => <SalesStatusBadge status={o.status} />,
    },
  ];

  const isQuotation = kind === 'quotation';
  const emptyAction =
    !filtered && can('sales.order.write') ? (
      isQuotation ? (
        <Button icon={Plus} href="/sales/quotations/new">
          {t('quotations.new')}
        </Button>
      ) : kind === 'order' ? (
        <Button variant="secondary" href="/sales/quotations">
          {t('orders.goQuotations')}
        </Button>
      ) : undefined
    ) : undefined;

  return (
    <div className="space-y-6">
      {!compact && (
        <Card>
          <div className="flex flex-col gap-3 p-4 md:flex-row md:items-end">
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
            <Field label={tc('labels.status')} className="w-full md:w-56">
              <Select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as SalesOrderStatus | '');
                  setPage(1);
                }}
              >
                <option value="">{t('list.allStatuses')}</option>
                {(kind ? STATUSES[kind] : []).map((s) => (
                  <option key={s} value={s}>
                    {t(`status.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {filtered && (
              <Button
                variant="ghost"
                onClick={() => {
                  setSearchInput('');
                  setSearch('');
                  setStatus('');
                  setPage(1);
                }}
              >
                {tc('actions.reset')}
              </Button>
            )}
          </div>
        </Card>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(o) => o.id}
          loading={loading && !data}
          sort={sort}
          onSortChange={(s) => {
            setSort({ key: s.key as SalesOrderSortField, dir: s.dir });
            setPage(1);
          }}
          onRowClick={(o) => router.push(href(o))}
          empty={
            <EmptyState
              icon={isQuotation ? FileText : ShoppingCart}
              module="sales"
              title={
                filtered
                  ? tc('table.emptyFiltered')
                  : customerId
                    ? t('customers.noOrders')
                    : isQuotation
                      ? t('quotations.emptyTitle')
                      : t('orders.emptyTitle')
              }
              description={
                filtered || customerId ? undefined : isQuotation ? t('quotations.emptyHint') : t('orders.emptyHint')
              }
              action={customerId ? undefined : emptyAction}
            />
          }
        />
        {data && data.total > (compact ? pageSize : 0) && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={
              compact
                ? undefined
                : (s) => {
                    setPageSize(s);
                    setPage(1);
                  }
            }
          />
        )}
      </Card>
    </div>
  );
}
