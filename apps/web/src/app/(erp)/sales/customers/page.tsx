'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Loader2, Plus, Search, SearchX, Users } from 'lucide-react';
import type { CustomerPage, CustomerStatusFilter } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied, StatusBadge } from '@/components/page-header';
import { ErrorBanner } from '@/components/admin/ui';
import { CustomerFormModal } from '@/components/sales/customer-form';
import {
  CreditMeter,
  EmptyState,
  SalesPageHeader,
  card,
  money,
  salesBtnPrimary,
  salesField,
} from '@/components/sales/ui';

const PAGE_SIZE = 25;

export default function CustomersPage() {
  const { can } = useAuth();
  const router = useRouter();
  const canRead = can('sales.customer.read');
  const canWrite = can('sales.customer.write');

  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState<CustomerStatusFilter>('active');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CustomerPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), status });
    if (debounced) qs.set('search', debounced);
    api<CustomerPage>(`/sales/customers?${qs}`)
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
  }, [canRead, debounced, status, page]);

  if (!canRead) return <AccessDenied permission="sales.customer.read" what="Customers" />;

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const cur = data?.currency ?? '';

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <SalesPageHeader
        icon={Users}
        title="Customers"
        description="Customer directory, balances and credit limits"
        trail={[{ label: 'Customers' }]}
        actions={
          canWrite && (
            <button onClick={() => setCreating(true)} className={salesBtnPrimary}>
              <Plus className="size-4" /> New customer
            </button>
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
              placeholder="Search name, code, phone, e-mail, tax ID…"
              className={clsx(salesField, 'w-full py-1.5 pl-9')}
              aria-label="Search customers"
            />
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm" role="tablist">
            {(['active', 'inactive', 'all'] as const).map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={status === s}
                onClick={() => {
                  setStatus(s);
                  setPage(1);
                }}
                className={clsx(
                  'rounded-md px-3 py-1 font-medium capitalize transition',
                  status === s
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800',
                )}
              >
                {s}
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
          debounced || status !== 'active' ? (
            <EmptyState icon={SearchX} title="No customer matches">
              Try another name, code or phone number.
            </EmptyState>
          ) : (
            <EmptyState icon={Users} title="No customers yet">
              Add your first customer to start sending quotations.
            </EmptyState>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">Contact</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                  <th className="hidden px-4 py-2.5 text-right lg:table-cell">Open orders</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Credit</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className={clsx('divide-y divide-slate-100', loading && 'opacity-60')}>
                {data?.items.map((c, i) => {
                  const used = Number(c.balance) + Number(c.openOrders);
                  const over = c.availableCredit !== null && Number(c.availableCredit) < 0;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => router.push(`/sales/customers/${c.id}`)}
                      style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}
                      className="animate-fade-up group cursor-pointer transition-colors hover:bg-blue-50/40"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 group-hover:text-blue-700">
                          {c.name}
                        </div>
                        <div className="font-mono text-xs text-slate-400">{c.code}</div>
                      </td>
                      <td className="hidden px-4 py-2.5 text-slate-600 md:table-cell">
                        <div>{c.phone ?? '—'}</div>
                        <div className="text-xs text-slate-400">{c.email}</div>
                      </td>
                      <td
                        className={clsx(
                          'px-4 py-2.5 text-right whitespace-nowrap tabular-nums',
                          Number(c.balance) > 0 ? 'font-medium text-slate-900' : 'text-slate-500',
                        )}
                      >
                        {money(c.balance, cur)}
                      </td>
                      <td className="hidden px-4 py-2.5 text-right whitespace-nowrap text-slate-600 tabular-nums lg:table-cell">
                        {money(c.openOrders, cur)}
                      </td>
                      <td className="hidden px-4 py-2.5 sm:table-cell">
                        <CreditMeter limit={c.creditLimit} used={used} currency={cur} compact />
                        {over && <span className="sr-only">Over the credit limit</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge active={c.isActive} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-sm text-slate-500">
            <span>
              {data.total} customer{data.total > 1 ? 's' : ''}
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

      <CustomerFormModal
        open={creating}
        customer={null}
        onClose={() => setCreating(false)}
        onSaved={(c) => router.push(`/sales/customers/${c.id}`)}
      />
    </div>
  );
}
