'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Plus,
  Search,
  SearchX,
  ShoppingCart,
} from 'lucide-react';
import {
  SALES_ORDER_STATUS_LABELS,
  type SalesOrderPage,
  type SalesOrderStatusCode,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied } from '@/components/page-header';
import { ErrorBanner } from '@/components/admin/ui';
import { OrderTable } from '@/components/sales/order-table';
import {
  EmptyState,
  SalesPageHeader,
  card,
  salesBtnPrimary,
  salesField,
} from '@/components/sales/ui';

const PAGE_SIZE = 25;

/** The Quotations page and the Sales orders page: same list, different statuses. */
export function OrderListPage({ kind }: { kind: 'quotations' | 'orders' }) {
  const { can } = useAuth();
  const canRead = can('sales.order.read');
  const canWrite = can('sales.order.write');
  const isQuotes = kind === 'quotations';

  const filters: { label: string; statuses: SalesOrderStatusCode[] }[] = isQuotes
    ? [
        { label: 'Open', statuses: ['QUOTATION'] },
        { label: 'Cancelled', statuses: ['CANCELLED'] },
      ]
    : [
        { label: 'All', statuses: ['CONFIRMED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED'] },
        { label: 'To deliver', statuses: ['CONFIRMED', 'PARTIALLY_DELIVERED'] },
        ...(['DELIVERED', 'CANCELLED'] as const).map((s) => ({
          label: SALES_ORDER_STATUS_LABELS[s],
          statuses: [s],
        })),
      ];

  const [filter, setFilter] = useState(0);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SalesOrderPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const statuses = filters[filter].statuses.join(',');
  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
      status: statuses,
    });
    if (debounced) qs.set('search', debounced);
    api<SalesOrderPage>(`/sales/orders?${qs}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [canRead, statuses, debounced, page]);

  if (!canRead) {
    return (
      <AccessDenied permission="sales.order.read" what={isQuotes ? 'Quotations' : 'Sales orders'} />
    );
  }
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const Icon = isQuotes ? FileText : ShoppingCart;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <SalesPageHeader
        icon={Icon}
        title={isQuotes ? 'Quotations' : 'Sales orders'}
        description={
          isQuotes
            ? 'Price offers sent to customers — confirm one to turn it into a sales order'
            : 'Confirmed customer orders'
        }
        trail={[{ label: isQuotes ? 'Quotations' : 'Sales orders' }]}
        actions={
          canWrite && (
            <Link href="/sales/quotations/new" className={salesBtnPrimary}>
              <Plus className="size-4" /> New quotation
            </Link>
          )
        }
      />

      <div className={clsx(card, 'animate-fade-up overflow-hidden')}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-3">
          <div className="relative min-w-[14rem] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search number or customer…"
              className={clsx(salesField, 'w-full py-1.5 pl-9')}
              aria-label="Search"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filters.map((f, i) => (
              <button
                key={f.label}
                onClick={() => {
                  setFilter(i);
                  setPage(1);
                }}
                className={clsx(
                  'rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition active:scale-95',
                  filter === i
                    ? 'bg-blue-600 text-white ring-blue-600 shadow-sm shadow-blue-600/30'
                    : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          {loading && <Loader2 className="size-4 animate-spin text-slate-400" />}
        </div>

        {error ? (
          <div className="p-4">
            <ErrorBanner message={error} />
          </div>
        ) : data && data.items.length === 0 && !loading ? (
          debounced ? (
            <EmptyState icon={SearchX} title="Nothing matches">
              Try another number or customer name.
            </EmptyState>
          ) : (
            <EmptyState
              icon={Icon}
              title={isQuotes ? 'No quotations here' : 'No sales orders here'}
              action={
                canWrite ? { label: 'New quotation', href: '/sales/quotations/new' } : undefined
              }
            >
              {isQuotes
                ? 'Create a quotation, send its PDF to the customer, then confirm it.'
                : 'Sales orders appear here when a quotation is confirmed.'}
            </EmptyState>
          )
        ) : (
          data && <OrderTable items={data.items} currency={data.currency} dimmed={loading} />
        )}

        {data && data.total > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-sm text-slate-500">
            <span>
              {data.total} {isQuotes ? 'quotation' : 'order'}
              {data.total > 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1}
                aria-label="Previous page"
                className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="px-2 tabular-nums">
                Page {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= totalPages}
                aria-label="Next page"
                className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
