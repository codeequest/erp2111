'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eraser, Wand2 } from 'lucide-react';
import {
  PAYMENT_METHODS_ACCEPTED,
  type PaymentDetail,
  type PaymentDirection,
  type PaymentInput,
  type PaymentMethod,
  type PaymentOpenDocument,
  type PaymentPartnerOption,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { DocStatusBadge, documentHref, fromCents, PartnerPicker, toCents, todayIso, usePaymentError } from './shared';

/** Oldest first: split `amount` (cents) over the documents. */
function suggest(amountCents: number, docs: PaymentOpenDocument[]): Record<string, string> {
  let left = amountCents;
  const out: Record<string, string> = {};
  for (const d of docs) {
    const due = toCents(d.amountDue) ?? 0;
    const take = Math.max(0, Math.min(left, due));
    out[d.id] = take > 0 ? fromCents(take) : '';
    left -= take;
  }
  return out;
}

export function PaymentForm({
  initialDirection,
  initialPartnerCode,
  initialDocumentId,
}: {
  initialDirection: PaymentDirection;
  /** From an invoice / bill page: preselect its partner… */
  initialPartnerCode?: string | null;
  /** …and allocate the payment to that document (amount = its amount due). */
  initialDocumentId?: string | null;
}) {
  const t = useT('payments');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const toast = useToast();
  const errorText = usePaymentError();

  const [direction, setDirection] = useState<PaymentDirection>(initialDirection);
  const partnerType = direction === 'IN' ? 'customer' : 'supplier';
  const [partner, setPartner] = useState<PaymentPartnerOption | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [docs, setDocs] = useState<PaymentOpenDocument[] | null>(null);
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState('');
  const [pendingDoc, setPendingDoc] = useState(initialDocumentId ?? null);

  // Preselect the partner given in the URL (exact code match).
  useEffect(() => {
    if (!initialPartnerCode) return;
    let cancelled = false;
    const params = new URLSearchParams({ partnerType: initialDirection === 'IN' ? 'customer' : 'supplier', search: initialPartnerCode });
    api<PaymentPartnerOption[]>(`/invoicing/payments/partner-options?${params}`)
      .then((res) => {
        const p = res.find((o) => o.code === initialPartnerCode);
        if (!cancelled && p) setPartner(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialPartnerCode, initialDirection]);


  useEffect(() => {
    api<{ currency: string }>('/invoicing/payments/lookups').then((l) => setCurrency(l.currency)).catch(() => undefined);
  }, []);

  // Open documents of the chosen partner.
  useEffect(() => {
    setDocs(null);
    setAlloc({});
    setTouched(false);
    if (!partner) return;
    let cancelled = false;
    api<PaymentOpenDocument[]>(`/invoicing/payments/open-documents?partnerType=${partnerType}&partnerId=${partner.id}`)
      .then((res) => !cancelled && setDocs(res))
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [partner, partnerType, errorText]);

  const amountCents = toCents(amount);

  // Suggested split, kept in sync with the amount until the user edits a line.
  useEffect(() => {
    if (touched || !docs) return;
    setAlloc(suggest(amountCents ?? 0, docs));
  }, [amountCents, docs, touched]);

  // Declared after the suggestion effect so it runs last and wins.
  // Once its open documents are loaded, pay the requested document in full.
  useEffect(() => {
    if (!pendingDoc || !docs) return;
    const d = docs.find((x) => x.id === pendingDoc);
    setPendingDoc(null);
    if (!d) return;
    setAmount(d.amountDue);
    setAlloc({ [d.id]: d.amountDue });
    setTouched(true);
  }, [pendingDoc, docs]);

  const lineErrors = useMemo(() => {
    const out: Record<string, string> = {};
    for (const d of docs ?? []) {
      const v = (alloc[d.id] ?? '').trim();
      if (!v) continue;
      const c = toCents(v);
      if (c == null) out[d.id] = t('form.errors.allocation');
      else if (c > (toCents(d.amountDue) ?? 0)) out[d.id] = t('form.errors.exceedsDue');
    }
    return out;
  }, [alloc, docs, t]);

  const allocatedCents = (docs ?? []).reduce((s, d) => s + (toCents(alloc[d.id] ?? '') ?? 0), 0);
  const advanceCents = (amountCents ?? 0) - allocatedCents;
  const overAllocated = amountCents != null && allocatedCents > amountCents;

  const amountError = submitted && (amountCents == null || amountCents <= 0) ? t('form.errors.amount') : undefined;
  const partnerError = submitted && !partner ? t('form.errors.partner') : undefined;
  const futureDate = paidAt > todayIso();
  const dateError = futureDate ? t('form.errors.futureDate') : undefined;

  function switchDirection(d: PaymentDirection) {
    setDirection(d);
    setPartner(null);
    setError(null);
    router.replace(`/invoicing/payments/new?direction=${d}`);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError(null);
    if (!partner || futureDate || amountCents == null || amountCents <= 0 || Object.keys(lineErrors).length || overAllocated) return;
    const body: PaymentInput = {
      direction,
      partnerId: partner.id,
      method,
      amount: fromCents(amountCents),
      paidAt,
      reference: reference.trim() || null,
      notes: notes.trim() || null,
      allocations: (docs ?? [])
        .map((d) => ({ documentId: d.id, cents: toCents(alloc[d.id] ?? '') ?? 0 }))
        .filter((a) => a.cents > 0)
        .map((a) => ({ documentId: a.documentId, amount: fromCents(a.cents) })),
    };
    setSaving(true);
    try {
      const p = await api<PaymentDetail>('/invoicing/payments', { method: 'POST', body: JSON.stringify(body) });
      toast.success(t('form.saved', { number: p.number }));
      router.push(`/invoicing/payments/${p.id}`);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  const title = direction === 'IN' ? t('form.titleIn') : t('form.titleOut');
  const money = (v: string | number) => (currency ? f.currency(v, currency) : f.money(v));

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('list.title'), href: '/invoicing/payments' }, { label: title }]}
        title={title}
        subtitle={t('form.subtitle')}
      />

      <Tabs
        label={t('list.direction')}
        items={[
          { key: 'IN', label: t('directionLong.IN') },
          { key: 'OUT', label: t('directionLong.OUT') },
        ]}
        value={direction}
        onChange={(k) => switchDirection(k as PaymentDirection)}
      />

      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('form.payment')} />
          <CardBody className="space-y-4">
            <PartnerPicker
              key={partnerType}
              partnerType={partnerType}
              value={partner?.id ?? ''}
              onChange={setPartner}
              error={partnerError}
              required
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('form.amount')} required error={amountError}>
                <Input
                  numeric
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  dir="ltr"
                />
              </Field>
              <Field label={t('form.date')} required error={dateError}>
                <Input type="date" value={paidAt} max={todayIso()} onChange={(e) => setPaidAt(e.target.value)} />
              </Field>
              <Field label={t('form.method')} required>
                <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  {PAYMENT_METHODS_ACCEPTED.map((m) => (
                    <option key={m} value={m}>
                      {t(`method.${m}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('form.reference')} hint={t('form.referenceHint')}>
                <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} dir="auto" />
              </Field>
              <Field label={t('form.notes')} className="sm:col-span-2">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
              </Field>
            </div>
          </CardBody>
        </Card>

        <Card className="h-fit">
          <CardHeader title={tc('labels.total')} />
          <CardBody>
            <dl className="divide-y divide-slate-100">
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <dt className="text-slate-500">{t('form.amount')}</dt>
                <dd className="tabular-nums text-slate-900">{money(amountCents != null ? fromCents(amountCents) : 0)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
                <dt className="text-slate-500">{t('form.allocated')}</dt>
                <dd className={overAllocated ? 'tabular-nums font-medium text-red-700' : 'tabular-nums text-slate-900'}>
                  {money(fromCents(allocatedCents))}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 text-base">
                <dt className="font-medium text-slate-700">{t('form.advance')}</dt>
                <dd className={advanceCents > 0 ? 'tabular-nums font-semibold text-amber-800' : 'tabular-nums font-semibold text-slate-900'}>
                  {money(fromCents(Math.max(0, advanceCents)))}
                </dd>
              </div>
            </dl>
            {overAllocated && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {t('form.errors.exceedsAmount')}
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title={t('form.allocation')}
          description={docs && docs.length ? t('form.allocationHint') : undefined}
          actions={
            docs && docs.length ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon={Eraser}
                  onClick={() => {
                    setTouched(true);
                    setAlloc({});
                  }}
                >
                  {t('form.clearAllocation')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  icon={Wand2}
                  onClick={() => {
                    setTouched(false);
                    setAlloc(suggest(amountCents ?? 0, docs));
                  }}
                >
                  {t('form.autoAllocate')}
                </Button>
              </div>
            ) : undefined
          }
        />
        {!partner ? (
          <CardBody>
            <p className="text-sm text-slate-500">{t('form.pickPartnerFirst')}</p>
          </CardBody>
        ) : docs == null ? (
          <CardBody>
            <p className="text-sm text-slate-500">{tc('labels.loading')}</p>
          </CardBody>
        ) : docs.length === 0 ? (
          <CardBody>
            <Alert tone="info">{t('form.noOpenDocuments')}</Alert>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 rtl:normal-case rtl:tracking-normal">
                <tr>
                  <th className="h-10 px-4 text-start">{t('form.document')}</th>
                  <th className="hidden h-10 px-4 text-start sm:table-cell">{t('form.issueDate')}</th>
                  <th className="h-10 px-4 text-start">{t('form.dueDate')}</th>
                  <th className="hidden h-10 px-4 text-end md:table-cell">{t('form.total')}</th>
                  <th className="h-10 px-4 text-end">{t('form.due')}</th>
                  <th className="h-10 w-44 px-4 text-end">{t('form.allocate')}</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-3">
                      <Link
                        href={documentHref(d.type, d.id)}
                        target="_blank"
                        dir="ltr"
                        className="rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      >
                        {d.number}
                      </Link>
                      {d.partnerRef && (
                        <div className="text-xs text-slate-500" dir="ltr">
                          {d.partnerRef}
                        </div>
                      )}
                      <div className="mt-1">
                        <DocStatusBadge status={d.status} />
                      </div>
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">{f.date(d.issueDate)}</td>
                    <td className="px-4 py-3">
                      <div>{f.date(d.dueDate ?? d.issueDate)}</div>
                      {d.overdue && (
                        <div className="mt-1">
                          <StatusBadge status="overdue" tone="danger" />
                        </div>
                      )}
                    </td>
                    <td className="hidden px-4 py-3 text-end tabular-nums md:table-cell">
                      {f.money(d.total)}
                      {Number(d.credited) > 0 && (
                        <div className="text-xs text-slate-500">
                          {t('kind.CREDIT_NOTE')} −{f.money(d.credited)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-end font-medium tabular-nums">{f.money(d.amountDue)}</td>
                    <td className="px-4 py-2">
                      <Field label={t('form.allocateLabel', { number: d.number })} hideLabel error={lineErrors[d.id]}>
                        <Input
                          numeric
                          dir="ltr"
                          value={alloc[d.id] ?? ''}
                          placeholder="0.00"
                          onChange={(e) => {
                            setTouched(true);
                            setAlloc((a) => ({ ...a, [d.id]: e.target.value }));
                          }}
                        />
                      </Field>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-xl md:border">
        <Button type="button" variant="secondary" href="/invoicing/payments">
          {tc('actions.cancel')}
        </Button>
        <Button type="submit" loading={saving}>
          {t('form.submit')}
        </Button>
      </div>
    </form>
  );
}
