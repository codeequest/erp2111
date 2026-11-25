'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Undo2 } from 'lucide-react';
import type { RetDetail, RetInput, RetOrderPrefill, RetPrefillLine } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  Field,
  Input,
  PageHeader,
  Spinner,
  Textarea,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import {
  DECIMAL,
  SalesStatusBadge,
  normaliseDecimal,
  todayIso,
  toUnits,
  useDeliveryError,
  useUnitLabel,
} from './ui';

/** Register goods sent back by the customer against one sales order (only delivered quantities). */
export function ReturnForm({ salesOrderId }: { salesOrderId: string }) {
  const t = useT('deliveries');
  const ts = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useDeliveryError();
  const unitLabel = useUnitLabel();

  const [prefill, setPrefill] = useState<RetOrderPrefill | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [returnedAt, setReturnedAt] = useState(todayIso());
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    api<RetOrderPrefill>(`/sales/returns/from-order/${salesOrderId}`)
      .then((p) => {
        setPrefill(p);
        // Nothing is prefilled: a return is the exception, the user types what came back.
        setQty(Object.fromEntries(p.lines.map((l) => [l.salesOrderLineId, '0'])));
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [salesOrderId, errorText]);

  useEffect(load, [load]);

  const lineError = (l: RetPrefillLine): string | null => {
    const v = normaliseDecimal(qty[l.salesOrderLineId] ?? '');
    if (v === '') return null;
    if (!DECIMAL.test(v)) return t('returns.form.invalid');
    if (toUnits(v) > toUnits(l.returnable)) return t('returns.form.tooMuch', { max: f.qty(l.returnable) });
    return null;
  };

  const toPost = useMemo(
    () =>
      (prefill?.lines ?? [])
        .map((l) => ({ l, v: normaliseDecimal(qty[l.salesOrderLineId] ?? '') }))
        .filter(({ v }) => DECIMAL.test(v) && toUnits(v) > 0n),
    [prefill, qty],
  );

  const breadcrumbs = [
    { label: ts('orders.title'), href: '/sales/orders' },
    ...(prefill ? [{ label: prefill.order.number, href: `/sales/orders/${prefill.order.id}`, ltr: true }] : []),
    { label: t('returns.title'), href: '/sales/returns' },
  ];

  if (loadError) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="sales" breadcrumbs={breadcrumbs} title={t('returns.new')} />
        <Alert
          tone="error"
          action={
            <Button variant="secondary" size="sm" onClick={load}>
              {tc('actions.retry')}
            </Button>
          }
        >
          {loadError}
        </Alert>
      </div>
    );
  }
  if (!prefill) return <Spinner label={tc('labels.loading')} />;

  const { order } = prefill;
  const returnable = prefill.returnable;
  const hasErrors = prefill.lines.some((l) => lineError(l) !== null);
  const reasonError = submitted && !reason.trim() ? t('returns.form.reasonRequired') : undefined;

  function validate(): boolean {
    setSubmitted(true);
    if (hasErrors || !reason.trim()) return false;
    if (toPost.length === 0) {
      setFormError(t('returns.form.nothing'));
      return false;
    }
    setFormError(null);
    return true;
  }

  async function submit() {
    setBusy(true);
    const body: RetInput = {
      salesOrderId: order.id,
      returnedAt,
      reason: reason.trim(),
      lines: toPost.map(({ l, v }) => ({ salesOrderLineId: l.salesOrderLineId, quantity: v })),
    };
    try {
      const ret = await api<RetDetail>('/sales/returns', { method: 'POST', body: JSON.stringify(body) });
      toast.success(
        ret.creditNote
          ? t('returns.form.createdWithCredit', { number: ret.number, credit: ret.creditNote.number })
          : t('returns.form.created', { number: ret.number }),
      );
      router.push(`/sales/returns/${ret.id}`);
    } catch (e) {
      setConfirming(false);
      setFormError(errorText(e));
      setBusy(false);
    }
  }

  const columns: DataTableColumn<RetPrefillLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', className: 'hidden sm:table-cell', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('returns.lines.product'),
      cell: (l) => (
        <div className="min-w-28">
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku} · {unitLabel(l.unit, l.unitFactor)}
          </div>
          <div className="mt-1 text-xs text-slate-600 sm:hidden">
            {t('returns.lines.returnable')}: <span className="font-medium tabular-nums">{f.qty(l.returnable)}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'delivered',
      header: t('returns.lines.delivered'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => <span className="tabular-nums">{f.qty(l.delivered)}</span>,
    },
    {
      key: 'returned',
      header: t('returns.lines.returned'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => <span className="tabular-nums">{f.qty(l.returned)}</span>,
    },
    {
      key: 'returnable',
      header: t('returns.lines.returnable'),
      align: 'end',
      className: 'hidden sm:table-cell',
      cell: (l) => <span className="font-medium tabular-nums">{f.qty(l.returnable)}</span>,
    },
    {
      key: 'price',
      header: t('returns.lines.orderPrice'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (l) => (
        <span className="tabular-nums whitespace-nowrap">
          {f.money(l.unitPrice)}
          {Number(l.discountPct) > 0 && <span className="block text-xs text-slate-500">−{f.number(l.discountPct)} %</span>}
        </span>
      ),
    },
    {
      key: 'toReturn',
      header: t('returns.lines.toReturn'),
      align: 'end',
      width: '7rem',
      cell: (l) => {
        const err = submitted || qty[l.salesOrderLineId] !== '0' ? lineError(l) : null;
        const closed = toUnits(l.returnable) === 0n;
        return (
          <Field
            label={`${t('returns.lines.toReturn')} — ${l.product.name}`}
            hideLabel
            error={err ?? undefined}
            className="min-w-20"
          >
            <Input
              numeric
              value={qty[l.salesOrderLineId] ?? ''}
              disabled={closed || !returnable}
              invalid={!!err}
              onChange={(e) => setQty((q) => ({ ...q, [l.salesOrderLineId]: e.target.value }))}
            />
          </Field>
        );
      },
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={breadcrumbs}
        title={t('returns.form.title', { number: order.number })}
        subtitle={
          <>
            <bdi>{order.customer.name}</bdi> — {t('returns.form.subtitle')}
          </>
        }
        status={<SalesStatusBadge status={order.status} />}
        actions={
          returnable && (
            <>
              <Button
                variant="secondary"
                onClick={() => setQty(Object.fromEntries(prefill.lines.map((l) => [l.salesOrderLineId, l.returnable])))}
              >
                {t('returns.form.fillAll')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setQty(Object.fromEntries(prefill.lines.map((l) => [l.salesOrderLineId, '0'])))}
              >
                {t('returns.form.clearAll')}
              </Button>
              <Button icon={Undo2} iconClassName="rtl:rotate-180" onClick={() => validate() && setConfirming(true)}>
                {t('returns.form.submit')}
              </Button>
            </>
          )
        }
      />

      {!returnable ? (
        <Alert tone="warning">{t('returns.form.notReturnable', { status: ts(`status.${order.status}`) })}</Alert>
      ) : (
        <>
          <Alert tone="info">
            {t('returns.form.stockInfo', { warehouse: `${order.warehouse.code} — ${order.warehouse.name}` })}
          </Alert>
          <Alert tone={prefill.hasPostedInvoice ? 'warning' : 'info'}>
            {prefill.hasPostedInvoice ? t('returns.form.creditInfo') : t('returns.form.noCreditInfo')}
          </Alert>
        </>
      )}
      {formError && <Alert tone="error">{formError}</Alert>}

      <div className="grid gap-6 2xl:grid-cols-3">
        <Card className="overflow-hidden 2xl:col-span-2">
          <CardHeader title={t('returns.sections.lines')} />
          <DataTable
            caption={t('returns.sections.lines')}
            columns={columns}
            rows={prefill.lines}
            rowKey={(l) => l.salesOrderLineId}
          />
        </Card>
        <Card>
          <CardHeader title={t('returns.sections.info')} />
          <CardBody className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1">
            <Field label={t('returns.form.returnedAt')} required>
              <Input
                type="date"
                value={returnedAt}
                max={todayIso()}
                disabled={!returnable}
                onChange={(e) => setReturnedAt(e.target.value || todayIso())}
              />
            </Field>
            <Field label={t('returns.fields.warehouse')}>
              <Input value={`${order.warehouse.code} — ${order.warehouse.name}`} disabled readOnly />
            </Field>
            <Field label={t('returns.form.reason')} required error={reasonError} className="md:col-span-2 2xl:col-span-1">
              <Textarea
                value={reason}
                maxLength={500}
                disabled={!returnable}
                invalid={!!reasonError}
                placeholder={t('returns.form.reasonPlaceholder')}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>
      </div>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={submit}
        title={t('returns.form.confirmTitle')}
        message={t('returns.form.confirmBody', { lines: toPost.length })}
        confirmLabel={t('returns.form.submit')}
        loading={busy}
      />
    </div>
  );
}
