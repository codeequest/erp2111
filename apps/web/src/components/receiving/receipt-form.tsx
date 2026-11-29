'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PackageCheck } from 'lucide-react';
import type { GrDetail, GrInput, PoDetail, PoLine } from '@erp/shared';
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
import { PoStatusBadge } from '@/components/purchasing/ui';
import {
  DECIMAL,
  normaliseDecimal,
  subDecimal,
  todayIso,
  toUnits,
  useReceivingError,
  useUnitLabel,
} from './ui';

const RECEIVABLE = ['CONFIRMED', 'PARTIALLY_RECEIVED'];

/** Receive goods against one purchase order; remaining quantities are prefilled. */
export function ReceiptForm({ purchaseOrderId }: { purchaseOrderId: string }) {
  const t = useT('receiving');
  const tp = useT('purchasing');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useReceivingError();
  const unitLabel = useUnitLabel();

  const [po, setPo] = useState<PoDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [receivedAt, setReceivedAt] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const remaining = (l: PoLine) => {
    const r = subDecimal(l.quantity, l.receivedQty);
    return toUnits(r) > 0n ? r : '0';
  };

  useEffect(() => {
    api<PoDetail>(`/purchasing/orders/${purchaseOrderId}`)
      .then((p) => {
        setPo(p);
        setQty(Object.fromEntries(p.lines.map((l) => [l.id, remaining(l)])));
      })
      .catch((e) => setLoadError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseOrderId, errorText]);

  const lineError = (l: PoLine): string | null => {
    const v = normaliseDecimal(qty[l.id] ?? '');
    if (v === '') return null;
    if (!DECIMAL.test(v)) return t('receipts.form.invalid');
    if (toUnits(v) > toUnits(remaining(l))) return t('receipts.form.tooMuch', { max: f.qty(remaining(l)) });
    return null;
  };

  const toPost = useMemo(
    () =>
      (po?.lines ?? [])
        .map((l) => ({ l, v: normaliseDecimal(qty[l.id] ?? '') }))
        .filter(({ v }) => DECIMAL.test(v) && toUnits(v) > 0n),
    [po, qty],
  );

  if (loadError) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="purchasing"
          breadcrumbs={[{ label: t('receipts.title'), href: '/purchasing/receipts' }]}
          title={t('receipts.title')}
        />
        <Alert tone="error">{loadError}</Alert>
      </div>
    );
  }
  if (!po) return <Spinner label={tc('labels.loading')} />;

  const receivable = RECEIVABLE.includes(po.status);
  const openLines = po.lines.filter((l) => toUnits(remaining(l)) > 0n);
  const hasErrors = po.lines.some((l) => lineError(l) !== null);

  function validate(): boolean {
    setSubmitted(true);
    if (hasErrors) return false;
    if (toPost.length === 0) {
      setFormError(t('receipts.form.nothing'));
      return false;
    }
    setFormError(null);
    return true;
  }

  async function submit() {
    if (!po) return;
    setBusy(true);
    const body: GrInput = {
      purchaseOrderId: po.id,
      receivedAt,
      notes: notes.trim() || null,
      lines: toPost.map(({ l, v }) => ({ purchaseOrderLineId: l.id, quantity: v })),
    };
    try {
      const gr = await api<GrDetail>('/purchasing/receipts', { method: 'POST', body: JSON.stringify(body) });
      toast.success(t('receipts.form.created', { number: gr.number }));
      router.push(`/purchasing/receipts/${gr.id}`);
    } catch (e) {
      setConfirming(false);
      setFormError(errorText(e));
      setBusy(false);
    }
  }

  const columns: DataTableColumn<PoLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('receipts.lines.product'),
      cell: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku}
          </div>
        </div>
      ),
    },
    { key: 'unit', header: t('receipts.lines.unit'), cell: (l) => <span dir="ltr">{unitLabel(l.unit, l.unitFactor)}</span> },
    { key: 'ordered', header: t('receipts.lines.ordered'), align: 'end', cell: (l) => <span className="tabular-nums">{f.qty(l.quantity)}</span> },
    {
      key: 'received',
      header: t('receipts.lines.received'),
      align: 'end',
      className: 'hidden sm:table-cell',
      cell: (l) => <span className="tabular-nums">{f.qty(l.receivedQty)}</span>,
    },
    {
      key: 'remaining',
      header: t('receipts.lines.remaining'),
      align: 'end',
      cell: (l) => <span className="font-medium tabular-nums">{f.qty(remaining(l))}</span>,
    },
    {
      key: 'toReceive',
      header: t('receipts.lines.toReceive'),
      align: 'end',
      width: '10rem',
      cell: (l) => {
        const err = submitted || qty[l.id] !== remaining(l) ? lineError(l) : null;
        const closed = toUnits(remaining(l)) === 0n;
        return (
          <Field
            label={`${t('receipts.lines.toReceive')} — ${l.product.name}`}
            hideLabel
            error={err ?? undefined}
            className="min-w-28"
          >
            <Input
              numeric
              value={qty[l.id] ?? ''}
              disabled={closed || !receivable}
              invalid={!!err}
              onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
            />
          </Field>
        );
      },
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[
          { label: tp('orders.title'), href: '/purchasing/orders' },
          { label: po.number, href: `/purchasing/orders/${po.id}`, ltr: true },
          { label: t('receipts.title') },
        ]}
        title={t('receipts.form.title', { number: po.number })}
        subtitle={`${po.supplier.name} — ${t('receipts.form.subtitle')}`}
        status={<PoStatusBadge status={po.status} />}
        actions={
          receivable &&
          openLines.length > 0 && (
            <>
              <Button
                variant="secondary"
                onClick={() => setQty(Object.fromEntries(po.lines.map((l) => [l.id, remaining(l)])))}
              >
                {t('receipts.form.fillAll')}
              </Button>
              <Button variant="secondary" onClick={() => setQty(Object.fromEntries(po.lines.map((l) => [l.id, '0'])))}>
                {t('receipts.form.clearAll')}
              </Button>
              <Button icon={PackageCheck} onClick={() => validate() && setConfirming(true)}>
                {t('receipts.form.submit')}
              </Button>
            </>
          )
        }
      />

      {!receivable ? (
        <Alert tone="warning">
          {po.status === 'RECEIVED'
            ? t('receipts.form.fullyReceived')
            : t('receipts.form.notReceivable', { status: tp(`orders.statuses.${po.status}`) })}
        </Alert>
      ) : (
        <Alert tone="info">
          {t('receipts.form.stockInfo', { warehouse: `${po.warehouse.code} — ${po.warehouse.name}` })}
        </Alert>
      )}
      {formError && <Alert tone="error">{formError}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('receipts.sections.lines')} />
          <DataTable caption={t('receipts.sections.lines')} columns={columns} rows={po.lines} rowKey={(l) => l.id} />
        </Card>
        <Card>
          <CardHeader title={t('receipts.sections.info')} />
          <CardBody className="space-y-4">
            <Field label={t('receipts.form.receivedAt')} required>
              <Input
                type="date"
                value={receivedAt}
                max={todayIso()}
                disabled={!receivable}
                onChange={(e) => setReceivedAt(e.target.value || todayIso())}
              />
            </Field>
            <Field label={t('receipts.fields.warehouse')}>
              <Input value={`${po.warehouse.code} — ${po.warehouse.name}`} disabled readOnly />
            </Field>
            <Field label={t('receipts.form.notes')}>
              <Textarea
                value={notes}
                maxLength={2000}
                disabled={!receivable}
                placeholder={t('receipts.form.notesPlaceholder')}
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
        title={t('receipts.form.confirmTitle')}
        message={t('receipts.form.confirmBody', { lines: toPost.length })}
        confirmLabel={t('receipts.form.submit')}
        loading={busy}
      />
    </div>
  );
}
