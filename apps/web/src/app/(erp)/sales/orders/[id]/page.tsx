'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleCheckBig,
  FileDown,
  FileText,
  Loader2,
  Pencil,
  ShieldAlert,
  ShoppingCart,
  XCircle,
} from 'lucide-react';
import type { ConfirmCheck, SalesOrderDetail } from '@erp/shared';
import { api, apiOpen, ApiRequestError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied } from '@/components/page-header';
import { ErrorBanner, Field } from '@/components/admin/ui';
import { MarginCell, TotalsCard } from '@/components/sales/quotation-editor';
import {
  Modal,
  OrderStatusBadge,
  SalesPageHeader,
  card,
  day,
  money,
  qty,
  salesBtnDanger,
  salesBtnSecondary,
  salesBtnSuccess,
  salesInput,
} from '@/components/sales/ui';

export default function SalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const [o, setO] = useState<SalesOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  const load = useCallback(
    () =>
      api<SalesOrderDetail>(`/sales/orders/${id}`)
        .then(setO)
        .catch((e: Error) => setError(e.message)),
    [id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!can('sales.order.read'))
    return <AccessDenied permission="sales.order.read" what="Sales orders" />;
  if (!o) {
    return error ? (
      <div className="mx-auto max-w-3xl">
        <ErrorBanner message={error} />
      </div>
    ) : (
      <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" />
    );
  }

  const isQuote = o.status === 'QUOTATION';
  const seeCost = o.costTotal !== undefined;
  const hasDiscount = o.lines.some((l) => Number(l.discountPct) > 0);

  async function openPdf() {
    setPdfBusy(true);
    try {
      await apiOpen(`/sales/orders/${id}/pdf`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <SalesPageHeader
        icon={isQuote ? FileText : ShoppingCart}
        title={o.number}
        badge={<OrderStatusBadge status={o.status} />}
        description={
          <>
            {isQuote ? 'Quotation' : 'Sales order'} for{' '}
            <Link
              href={`/sales/customers/${o.customer.id}`}
              className="font-medium text-blue-600 hover:underline"
            >
              {o.customer.name}
            </Link>
            {o.quotationNo && <span className="text-slate-400"> · from {o.quotationNo}</span>}
          </>
        }
        trail={[
          isQuote
            ? { label: 'Quotations', href: '/sales/quotations' }
            : { label: 'Sales orders', href: '/sales/orders' },
          { label: o.number },
        ]}
        actions={
          <>
            <button onClick={openPdf} disabled={pdfBusy} className={salesBtnSecondary}>
              {pdfBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FileDown className="size-4" />
              )}{' '}
              PDF
            </button>
            {o.can.cancel && (
              <button
                onClick={() => setCancelling(true)}
                className={clsx(salesBtnSecondary, 'text-red-600 hover:bg-red-50')}
              >
                <Ban className="size-4" /> Cancel
              </button>
            )}
            {o.can.edit && (
              <Link href={`/sales/quotations/${o.id}/edit`} className={salesBtnSecondary}>
                <Pencil className="size-4" /> Edit
              </Link>
            )}
            {o.can.confirm && (
              <button onClick={() => setConfirming(true)} className={salesBtnSuccess}>
                <CircleCheckBig className="size-4" /> Confirm order
              </button>
            )}
          </>
        }
      />

      {celebrate && (
        <div className="animate-fade-up flex items-center gap-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 p-4 text-white shadow-lg shadow-emerald-500/20">
          <span className="animate-pop grid size-9 place-items-center rounded-full bg-white/20">
            <CheckCircle2 className="size-5" />
          </span>
          <div>
            <p className="font-semibold">Order confirmed — {o.number}</p>
            <p className="text-sm opacity-90">
              Stock is now reserved for this customer
              {o.creditOverride ? ' (credit limit overridden)' : ''}.
            </p>
          </div>
        </div>
      )}
      {o.status === 'CANCELLED' && (
        <div className="animate-fade-up flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          <XCircle className="size-5 text-slate-400" /> This {o.quotationNo ? 'order' : 'quotation'}{' '}
          was cancelled. The reason is in the audit log.
        </div>
      )}
      {o.creditOverride && !celebrate && (
        <div className="flex items-center gap-2 text-sm text-amber-700">
          <ShieldAlert className="size-4" /> Confirmed above the customer&apos;s credit limit.
        </div>
      )}
      {error && <ErrorBanner message={error} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Date" value={day(o.orderDate)} />
        <Fact
          label={isQuote ? 'Valid until' : 'Confirmed'}
          value={
            isQuote
              ? day(o.validUntil)
              : o.confirmedAt
                ? new Date(o.confirmedAt).toLocaleString()
                : '—'
          }
        />
        <Fact label="Ships from" value={`${o.warehouse.code} — ${o.warehouse.name}`} />
        <Fact label="Created by" value={o.createdBy.fullName} />
      </div>

      <div className={clsx(card, 'animate-fade-up overflow-hidden [animation-delay:60ms]')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="w-10 px-4 py-2.5 text-right">#</th>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Unit price</th>
                {hasDiscount && <th className="px-4 py-2.5 text-right">Disc.</th>}
                <th className="px-4 py-2.5 text-right">Tax</th>
                <th className="px-4 py-2.5 text-right">Net</th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">Total</th>
                {seeCost && <th className="px-4 py-2.5 text-right">Cost</th>}
                {seeCost && <th className="px-4 py-2.5 text-right">Margin</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {o.lines.map((l, i) => (
                <tr
                  key={l.id}
                  style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
                  className="animate-fade-up hover:bg-slate-50/60"
                >
                  <td className="px-4 py-2.5 text-right text-slate-400 tabular-nums">{l.lineNo}</td>
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-slate-800">{l.product.name}</p>
                    <p className="font-mono text-xs text-slate-400">{l.product.sku}</p>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                    {qty(l.quantity)} <span className="text-xs text-slate-400">{l.unit.code}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                    {money(l.unitPrice)}
                  </td>
                  {hasDiscount && (
                    <td className="px-4 py-2.5 text-right text-slate-600 tabular-nums">
                      {Number(l.discountPct) ? `${Number(l.discountPct)}%` : '—'}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-600 tabular-nums">
                    {Number(l.taxRate)}%
                    <span className="block text-[11px] text-slate-400">{money(l.tax)}</span>
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium whitespace-nowrap text-slate-900 tabular-nums">
                    {money(l.net)}
                  </td>
                  <td className="hidden px-4 py-2.5 text-right whitespace-nowrap text-slate-600 tabular-nums md:table-cell">
                    {money(l.total)}
                  </td>
                  {seeCost && (
                    <td className="px-4 py-2.5 text-right whitespace-nowrap text-slate-500 tabular-nums">
                      {money(l.cost)}
                    </td>
                  )}
                  {seeCost && (
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                      <MarginCell
                        margin={l.margin !== undefined ? Number(l.margin) : null}
                        pct={l.marginPct ? Number(l.marginPct) : null}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className={clsx(card, 'animate-fade-up p-5 text-sm [animation-delay:100ms]')}>
          <h2 className="font-semibold text-slate-900">Customer</h2>
          <p className="mt-2 font-medium text-slate-800">{o.customer.name}</p>
          <p className="font-mono text-xs text-slate-400">{o.customer.code}</p>
          <p className="mt-2 whitespace-pre-line text-slate-600">{o.customer.address}</p>
          <p className="text-slate-600">
            {[o.customer.phone, o.customer.email].filter(Boolean).join(' · ')}
          </p>
          {o.notes && (
            <>
              <h3 className="mt-4 font-semibold text-slate-900">Notes</h3>
              <p className="mt-1 whitespace-pre-line text-slate-600">{o.notes}</p>
            </>
          )}
        </div>
        <TotalsCard
          currency={o.currency}
          subtotal={Number(o.subtotal)}
          discount={Number(o.discountTotal)}
          tax={Number(o.taxTotal)}
          total={Number(o.total)}
          margin={
            seeCost
              ? { value: Number(o.marginTotal), pct: o.marginPct ? Number(o.marginPct) : null }
              : null
          }
        />
      </div>

      <ConfirmDialog
        open={confirming}
        order={o}
        onClose={() => setConfirming(false)}
        onDone={(saved) => {
          setO(saved);
          setConfirming(false);
          setCelebrate(true);
          window.history.replaceState(null, '', `/sales/orders/${saved.id}`);
        }}
      />
      <CancelDialog
        open={cancelling}
        order={o}
        onClose={() => setCancelling(false)}
        onDone={(saved) => {
          setO(saved);
          setCancelling(false);
          setCelebrate(false);
        }}
      />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={clsx(card, 'animate-fade-up px-4 py-3')}>
      <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
      <p className="mt-0.5 truncate font-medium text-slate-900" title={value}>
        {value}
      </p>
    </div>
  );
}

function ConfirmDialog({
  open,
  order,
  onClose,
  onDone,
}: {
  open: boolean;
  order: SalesOrderDetail;
  onClose: () => void;
  onDone: (o: SalesOrderDetail) => void;
}) {
  const [check, setCheck] = useState<ConfirmCheck | null>(null);
  const [override, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCheck(null);
    setOverride(false);
    setError(null);
    api<ConfirmCheck>(`/sales/orders/${order.id}/confirm-check`)
      .then(setCheck)
      .catch((e: Error) => setError(e.message));
  }, [open, order.id]);

  const stockBlocks = check ? !check.stock.ok && !check.stock.allowNegative : false;
  const creditBlocks = check ? !check.credit.ok && !(check.credit.canOverride && override) : false;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      onDone(
        await api<SalesOrderDetail>(`/sales/orders/${order.id}/confirm`, {
          method: 'POST',
          body: JSON.stringify({ overrideCredit: override }),
        }),
      );
    } catch (e) {
      // A 409 carries fresh check results (someone may have used the stock meanwhile).
      const body =
        e instanceof ApiRequestError ? (e.body as unknown as { check?: ConfirmCheck }) : undefined;
      if (body?.check) setCheck(body.check);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const c = check?.credit;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Confirm ${order.number}`}
      icon={CircleCheckBig}
      tone="emerald"
      wide
      footer={
        <>
          <button onClick={onClose} className={salesBtnSecondary}>
            Not now
          </button>
          <button
            onClick={confirm}
            disabled={!check || busy || stockBlocks || creditBlocks}
            className={salesBtnSuccess}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CircleCheckBig className="size-4" />
            )}
            Confirm order
          </button>
        </>
      }
    >
      {!check ? (
        error ? (
          <ErrorBanner message={error} />
        ) : (
          <Loader2 className="mx-auto my-10 size-6 animate-spin text-slate-400" />
        )
      ) : (
        <div className="space-y-5 text-sm">
          <p className="text-slate-600">
            The quotation becomes a sales order with an SO number and its stock is reserved. It
            can&apos;t be edited afterwards.
          </p>

          <section>
            <CheckTitle
              ok={check.stock.ok}
              warn={!check.stock.ok && check.stock.allowNegative}
              label="Stock availability"
              detail={
                check.stock.ok
                  ? `Enough stock in ${order.warehouse.code}`
                  : check.stock.allowNegative
                    ? 'Short, but the company allows negative stock'
                    : 'Not enough stock — reduce quantities or ship from another warehouse'
              }
            />
            <div className="mt-2 overflow-x-auto rounded-lg ring-1 ring-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Product</th>
                    <th className="px-3 py-1.5 text-right font-medium">Needed</th>
                    <th className="px-3 py-1.5 text-right font-medium">On hand</th>
                    <th className="px-3 py-1.5 text-right font-medium">Reserved</th>
                    <th className="px-3 py-1.5 text-right font-medium">Available</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {check.stock.lines.map((l) => {
                    const short = Number(l.shortage) > 0;
                    return (
                      <tr key={l.productId} className={clsx(short && 'bg-red-50/60')}>
                        <td className="px-3 py-1.5">
                          <span className="font-mono text-slate-400">{l.sku}</span> {l.name}
                        </td>
                        <td className="px-3 py-1.5 text-right font-medium tabular-nums">
                          {qty(l.required)} {l.unit}
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-500 tabular-nums">
                          {qty(l.onHand)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-500 tabular-nums">
                          {qty(l.reserved)}
                        </td>
                        <td
                          className={clsx(
                            'px-3 py-1.5 text-right font-medium tabular-nums',
                            short ? 'text-red-600' : 'text-emerald-700',
                          )}
                        >
                          {qty(l.available)}
                          {short && (
                            <span className="block text-[11px]">short {qty(l.shortage)}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {c && (
            <section>
              <CheckTitle
                ok={c.ok}
                warn={false}
                label="Credit limit"
                detail={
                  c.limit === null
                    ? 'No credit limit for this customer'
                    : c.ok
                      ? 'Within the credit limit'
                      : `${money(c.excess, order.currency)} over the limit`
                }
              />
              <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
                <Pair label="Balance" value={money(c.balance, order.currency)} />
                <Pair label="Other open orders" value={money(c.openOrders, order.currency)} />
                <Pair label="This order" value={money(c.thisOrder, order.currency)} />
                <Pair label="Exposure" value={money(c.exposure, order.currency)} strong />
                <Pair
                  label="Limit"
                  value={c.limit === null ? 'None' : money(c.limit, order.currency)}
                />
              </dl>
              {!c.ok &&
                (c.canOverride ? (
                  <label className="animate-fade-up mt-3 flex cursor-pointer items-start gap-2.5 rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
                    <input
                      type="checkbox"
                      checked={override}
                      onChange={(e) => setOverride(e.target.checked)}
                      className="mt-0.5 size-4 accent-amber-600"
                    />
                    <span>
                      <b>Confirm above the limit.</b> This is recorded on the order and in the audit
                      log.
                    </span>
                  </label>
                ) : (
                  <p className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-red-700 ring-1 ring-red-200">
                    <ShieldAlert className="size-4 shrink-0" /> Ask a manager with the{' '}
                    <code className="rounded bg-white px-1">sales.credit.override</code> permission
                    to confirm it.
                  </p>
                ))}
            </section>
          )}
          {error && <ErrorBanner message={error} />}
        </div>
      )}
    </Modal>
  );
}

function CheckTitle({
  ok,
  warn,
  label,
  detail,
}: {
  ok: boolean;
  warn: boolean;
  label: string;
  detail: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={clsx(
          'animate-pop grid size-6 place-items-center rounded-full text-white shadow-sm',
          ok ? 'bg-emerald-500' : warn ? 'bg-amber-500' : 'bg-red-500',
        )}
      >
        {ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-3.5" />}
      </span>
      <div>
        <p className="font-semibold text-slate-900">{label}</p>
        <p
          className={clsx(
            'text-xs',
            ok ? 'text-slate-500' : warn ? 'text-amber-700' : 'text-red-600',
          )}
        >
          {detail}
        </p>
      </div>
    </div>
  );
}

function Pair({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd
        className={clsx('tabular-nums', strong ? 'font-semibold text-slate-900' : 'text-slate-700')}
      >
        {value}
      </dd>
    </div>
  );
}

function CancelDialog({
  open,
  order,
  onClose,
  onDone,
}: {
  open: boolean;
  order: SalesOrderDetail;
  onClose: () => void;
  onDone: (o: SalesOrderDetail) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
      setTouched(false);
    }
  }, [open]);
  const tooShort = reason.trim().length < 3;

  async function cancel() {
    setTouched(true);
    if (tooShort) return;
    setBusy(true);
    setError(null);
    try {
      onDone(
        await api<SalesOrderDetail>(`/sales/orders/${order.id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: reason.trim() }),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isQuote = order.status === 'QUOTATION';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Cancel ${order.number}`}
      icon={Ban}
      tone="red"
      footer={
        <>
          <button onClick={onClose} className={salesBtnSecondary}>
            Keep it
          </button>
          <button onClick={cancel} disabled={busy} className={salesBtnDanger}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Ban className="size-4" />}
            Cancel {isQuote ? 'quotation' : 'order'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">
          {isQuote
            ? 'The quotation is kept for the record but can no longer be confirmed.'
            : 'The order is kept for the record and its stock reservation is released. This cannot be undone.'}
        </p>
        <Field
          label="Reason *"
          error={touched && tooShort ? 'Give a reason (at least 3 characters)' : null}
        >
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            autoFocus
            className={clsx(salesInput, 'resize-y')}
            placeholder="e.g. Customer changed their mind"
          />
        </Field>
        {error && <ErrorBanner message={error} />}
      </div>
    </Modal>
  );
}
