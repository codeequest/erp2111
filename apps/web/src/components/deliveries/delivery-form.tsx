'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Truck } from 'lucide-react';
import type { DnDetail, DnInput, DnOrderPrefill, DnPrefillLine } from '@erp/shared';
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

/** Base units needed for `qty` order-line units (float: only used for the on-screen stock warning). */
function baseUnits(qty: string, factor: string): number {
  return Number(qty) * Number(factor);
}

/** Deliver goods against one sales order; remaining quantities are prefilled (partial delivery allowed). */
export function DeliveryForm({ salesOrderId }: { salesOrderId: string }) {
  const t = useT('deliveries');
  const ts = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useDeliveryError();
  const unitLabel = useUnitLabel();

  const [prefill, setPrefill] = useState<DnOrderPrefill | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [deliveredAt, setDeliveredAt] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    api<DnOrderPrefill>(`/sales/deliveries/from-order/${salesOrderId}`)
      .then((p) => {
        setPrefill(p);
        setQty(Object.fromEntries(p.lines.map((l) => [l.salesOrderLineId, l.remaining])));
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [salesOrderId, errorText]);

  useEffect(load, [load]);

  const lineError = (l: DnPrefillLine): string | null => {
    const v = normaliseDecimal(qty[l.salesOrderLineId] ?? '');
    if (v === '') return null;
    if (!DECIMAL.test(v)) return t('deliveries.form.invalid');
    if (toUnits(v) > toUnits(l.remaining)) return t('deliveries.form.tooMuch', { max: f.qty(l.remaining) });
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
    { label: t('deliveries.title'), href: '/sales/deliveries' },
  ];

  if (loadError) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="sales" breadcrumbs={breadcrumbs} title={t('deliveries.new')} />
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
  const deliverable = prefill.deliverable;
  const short = (l: DnPrefillLine) => {
    const v = normaliseDecimal(qty[l.salesOrderLineId] ?? '');
    return DECIMAL.test(v) && baseUnits(v, l.unitFactor) > Number(l.onHand) + 1e-9;
  };
  const anyShort = !prefill.allowNegativeStock && toPost.some(({ l }) => short(l));
  const hasErrors = prefill.lines.some((l) => lineError(l) !== null);
  const fullyDelivered = order.status === 'DELIVERED';

  function validate(): boolean {
    setSubmitted(true);
    if (hasErrors) return false;
    if (toPost.length === 0) {
      setFormError(t('deliveries.form.nothing'));
      return false;
    }
    setFormError(null);
    return true;
  }

  async function submit() {
    setBusy(true);
    const body: DnInput = {
      salesOrderId: order.id,
      deliveredAt,
      notes: notes.trim() || null,
      lines: toPost.map(({ l, v }) => ({ salesOrderLineId: l.salesOrderLineId, quantity: v })),
    };
    try {
      const dn = await api<DnDetail>('/sales/deliveries', { method: 'POST', body: JSON.stringify(body) });
      toast.success(t('deliveries.form.created', { number: dn.number }));
      router.push(`/sales/deliveries/${dn.id}`);
    } catch (e) {
      setConfirming(false);
      setFormError(errorText(e));
      setBusy(false);
    }
  }

  const columns: DataTableColumn<DnPrefillLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', className: 'hidden sm:table-cell', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('deliveries.lines.product'),
      cell: (l) => (
        <div className="min-w-28">
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku} · {unitLabel(l.unit, l.unitFactor)}
          </div>
          <div className="mt-1 text-xs text-slate-600 sm:hidden">
            {t('deliveries.lines.remaining')}: <span className="font-medium tabular-nums">{f.qty(l.remaining)}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'ordered',
      header: t('deliveries.lines.ordered'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => <span className="tabular-nums">{f.qty(l.ordered)}</span>,
    },
    {
      key: 'delivered',
      header: t('deliveries.lines.delivered'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => <span className="tabular-nums">{f.qty(l.delivered)}</span>,
    },
    {
      key: 'remaining',
      header: t('deliveries.lines.remaining'),
      align: 'end',
      className: 'hidden sm:table-cell',
      cell: (l) => <span className="font-medium tabular-nums">{f.qty(l.remaining)}</span>,
    },
    {
      key: 'onHand',
      header: t('deliveries.lines.onHand'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (l) => (
        <span className={clsx('tabular-nums whitespace-nowrap', short(l) && 'font-medium text-red-700')}>
          {f.qty(l.onHand)} <span dir="ltr" className="text-xs text-slate-500">{l.baseUnit.code}</span>
        </span>
      ),
    },
    {
      key: 'toDeliver',
      header: t('deliveries.lines.toDeliver'),
      align: 'end',
      width: '7rem',
      cell: (l) => {
        const err = submitted || qty[l.salesOrderLineId] !== l.remaining ? lineError(l) : null;
        const closed = toUnits(l.remaining) === 0n;
        return (
          <Field
            label={`${t('deliveries.lines.toDeliver')} — ${l.product.name}`}
            hideLabel
            error={err ?? undefined}
            className="min-w-20"
          >
            <Input
              numeric
              value={qty[l.salesOrderLineId] ?? ''}
              disabled={closed || !deliverable}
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
        title={t('deliveries.form.title', { number: order.number })}
        subtitle={
          <>
            <bdi>{order.customer.name}</bdi> — {t('deliveries.form.subtitle')}
          </>
        }
        status={<SalesStatusBadge status={order.status} />}
        actions={
          deliverable && (
            <>
              <Button
                variant="secondary"
                onClick={() => setQty(Object.fromEntries(prefill.lines.map((l) => [l.salesOrderLineId, l.remaining])))}
              >
                {t('deliveries.form.fillAll')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => setQty(Object.fromEntries(prefill.lines.map((l) => [l.salesOrderLineId, '0'])))}
              >
                {t('deliveries.form.clearAll')}
              </Button>
              <Button icon={Truck} onClick={() => validate() && setConfirming(true)}>
                {t('deliveries.form.submit')}
              </Button>
            </>
          )
        }
      />

      {!deliverable ? (
        <Alert tone="warning">
          {fullyDelivered
            ? t('deliveries.form.fullyDelivered')
            : t('deliveries.form.notDeliverable', { status: ts(`status.${order.status}`) })}
        </Alert>
      ) : (
        <Alert tone="info">
          {t('deliveries.form.stockInfo', { warehouse: `${order.warehouse.code} — ${order.warehouse.name}` })}
        </Alert>
      )}
      {deliverable && anyShort && <Alert tone="warning">{t('deliveries.form.shortStock')}</Alert>}
      {formError && <Alert tone="error">{formError}</Alert>}

      <div className="grid gap-6 2xl:grid-cols-3">
        <Card className="overflow-hidden 2xl:col-span-2">
          <CardHeader title={t('deliveries.sections.lines')} />
          <DataTable
            caption={t('deliveries.sections.lines')}
            columns={columns}
            rows={prefill.lines}
            rowKey={(l) => l.salesOrderLineId}
          />
        </Card>
        <Card>
          <CardHeader title={t('deliveries.sections.info')} />
          <CardBody className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1">
            <Field label={t('deliveries.form.deliveredAt')} required>
              <Input
                type="date"
                value={deliveredAt}
                max={todayIso()}
                disabled={!deliverable}
                onChange={(e) => setDeliveredAt(e.target.value || todayIso())}
              />
            </Field>
            <Field label={t('deliveries.fields.warehouse')}>
              <Input value={`${order.warehouse.code} — ${order.warehouse.name}`} disabled readOnly />
            </Field>
            <Field label={t('deliveries.form.notes')} className="md:col-span-2 2xl:col-span-1">
              <Textarea
                value={notes}
                maxLength={2000}
                disabled={!deliverable}
                placeholder={t('deliveries.form.notesPlaceholder')}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>
      </div>

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={submit}
        title={t('deliveries.form.confirmTitle')}
        message={t('deliveries.form.confirmBody', { lines: toPost.length })}
        confirmLabel={t('deliveries.form.submit')}
        loading={busy}
      />
    </div>
  );
}
