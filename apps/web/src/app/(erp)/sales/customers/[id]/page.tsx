'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  CalendarClock,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Receipt,
  UserRound,
} from 'lucide-react';
import type { CustomerDetail } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied, StatusBadge } from '@/components/page-header';
import { ErrorBanner } from '@/components/admin/ui';
import { CustomerFormModal } from '@/components/sales/customer-form';
import { OrderTable } from '@/components/sales/order-table';
import {
  CreditMeter,
  EmptyState,
  SalesPageHeader,
  card,
  money,
  salesBtnPrimary,
  salesBtnSecondary,
} from '@/components/sales/ui';

export default function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const canWrite = can('sales.customer.write');
  const canQuote = can('sales.order.write');

  const [c, setC] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api<CustomerDetail>(`/sales/customers/${id}`)
        .then(setC)
        .catch((e: Error) => setError(e.message)),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!can('sales.customer.read'))
    return <AccessDenied permission="sales.customer.read" what="Customers" />;
  if (!c) {
    return error ? (
      <div className="mx-auto max-w-3xl">
        <ErrorBanner message={error} />
      </div>
    ) : (
      <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" />
    );
  }

  async function toggleActive() {
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      setC(
        await api<CustomerDetail>(`/sales/customers/${c.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: !c.isActive }),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const used = Number(c.balance) + Number(c.openOrders);
  const over = c.availableCredit !== null && Number(c.availableCredit) < 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <SalesPageHeader
        icon={UserRound}
        title={c.name}
        badge={<StatusBadge active={c.isActive} />}
        description={<span className="font-mono">{c.code}</span>}
        trail={[{ label: 'Customers', href: '/sales/customers' }, { label: c.name }]}
        actions={
          <>
            {canWrite && (
              <button onClick={toggleActive} disabled={busy} className={salesBtnSecondary}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Power className="size-4" />}
                {c.isActive ? 'Deactivate' : 'Activate'}
              </button>
            )}
            {canWrite && (
              <button onClick={() => setEditing(true)} className={salesBtnSecondary}>
                <Pencil className="size-4" /> Edit
              </button>
            )}
            {canQuote && c.isActive && (
              <Link href={`/sales/quotations/new?customerId=${c.id}`} className={salesBtnPrimary}>
                <Plus className="size-4" /> New quotation
              </Link>
            )}
          </>
        }
      />

      {error && <ErrorBanner message={error} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi
          label="Balance"
          hint="Open invoices less payments"
          value={money(c.balance, c.currency)}
          icon={Receipt}
          delay={0}
        />
        <Kpi
          label="Open orders"
          hint="Confirmed, not invoiced yet"
          value={money(c.openOrders, c.currency)}
          icon={FileText}
          delay={60}
        />
        <div className={clsx(card, 'animate-fade-up p-4 [animation-delay:120ms]')}>
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Available credit
          </p>
          <p
            className={clsx(
              'mt-1 text-2xl font-semibold tabular-nums',
              over ? 'text-red-600' : 'text-slate-900',
            )}
          >
            {c.availableCredit === null ? 'Unlimited' : money(c.availableCredit, c.currency)}
          </p>
          <div className="mt-2">
            <CreditMeter limit={c.creditLimit} used={used} currency={c.currency} />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className={clsx(card, 'animate-fade-up space-y-3 p-5 text-sm')}>
          <h2 className="font-semibold text-slate-900">Details</h2>
          <Info icon={Phone} value={c.phone} />
          <Info icon={Mail} value={c.email} href={c.email ? `mailto:${c.email}` : undefined} />
          <Info icon={MapPin} value={c.address} multiline />
          <Info
            icon={CalendarClock}
            value={c.paymentTermDays ? `Pays within ${c.paymentTermDays} days` : 'Due on receipt'}
          />
          <dl className="space-y-2 border-t border-slate-100 pt-3">
            <Row label="Tax ID" value={c.taxId ?? '—'} mono />
            <Row
              label="Credit limit"
              value={c.creditLimit ? money(c.creditLimit, c.currency) : 'No limit'}
            />
            <Row label="Customer since" value={new Date(c.createdAt).toLocaleDateString()} />
          </dl>
          {c.notes && (
            <p className="rounded-md bg-amber-50/70 p-3 text-xs whitespace-pre-line text-amber-900 ring-1 ring-amber-200/60">
              {c.notes}
            </p>
          )}
        </div>

        <div className={clsx(card, 'animate-fade-up overflow-hidden [animation-delay:80ms]')}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="font-semibold text-slate-900">Recent quotations and orders</h2>
            <Link
              href="/sales/orders"
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              All orders
            </Link>
          </div>
          {c.recentOrders.length === 0 ? (
            <EmptyState icon={FileText} title="No quotation yet">
              Quotations and orders for {c.name} will appear here.
            </EmptyState>
          ) : (
            <OrderTable items={c.recentOrders} currency={c.currency} showCustomer={false} />
          )}
        </div>
      </div>

      <CustomerFormModal
        open={editing}
        customer={c}
        onClose={() => setEditing(false)}
        onSaved={(saved) => {
          setC(saved);
          setEditing(false);
        }}
      />
    </div>
  );
}

function Kpi({
  label,
  hint,
  value,
  icon: Icon,
  delay,
}: {
  label: string;
  hint: string;
  value: string;
  icon: typeof Receipt;
  delay: number;
}) {
  return (
    <div
      className={clsx(
        card,
        'animate-fade-up p-4 transition hover:-translate-y-0.5 hover:shadow-md',
      )}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-start justify-between">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
        <Icon className="size-4 text-blue-500" />
      </div>
      <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-slate-400">{hint}</p>
    </div>
  );
}

function Info({
  icon: Icon,
  value,
  href,
  multiline,
}: {
  icon: typeof Phone;
  value: string | null;
  href?: string;
  multiline?: boolean;
}) {
  return (
    <div className="flex gap-2.5 text-slate-700">
      <Icon className="mt-0.5 size-4 shrink-0 text-slate-400" />
      {value ? (
        href ? (
          <a href={href} className="truncate text-blue-600 hover:underline">
            {value}
          </a>
        ) : (
          <span className={clsx(multiline && 'whitespace-pre-line')}>{value}</span>
        )
      ) : (
        <span className="text-slate-400">—</span>
      )}
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className={clsx('text-right text-slate-800', mono && 'font-mono text-xs')}>{value}</dd>
    </div>
  );
}
