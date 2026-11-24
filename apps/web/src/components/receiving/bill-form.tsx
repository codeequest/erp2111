'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import type {
  BillDetail,
  BillInput,
  BillLookups,
  BillPoPrefill,
  BillProductOption,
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
  Spinner,
  Textarea,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { TotalRow } from '@/components/purchasing/po-form';
import { BillProductPicker } from './bill-product-picker';
import { DECIMAL, normaliseDecimal, round2, todayIso, toUnits, useReceivingError, useUnitLabel } from './ui';

interface LineState {
  key: string;
  purchaseOrderLineId: string | null;
  product: { id: string; sku: string; name: string } | null;
  /** "PO line 2 · BOX of 12" info for PO lines */
  poInfo: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  /** '' = PO line rate (PO lines) or no tax (other lines) */
  taxRateId: string;
  /** Rate used when taxRateId is '' (PO line rate) */
  fallbackRate: string;
}

const PERCENT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
let keySeq = 0;
const nextKey = () => `b${++keySeq}`;
/** "12.5000" -> "12.5" */
const trimZeros = (v: string) => (v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v);

/** Create (no initial) or edit a draft supplier bill; `purchaseOrderId` preloads lines from a PO. */
export function BillForm({ initial, purchaseOrderId }: { initial?: BillDetail; purchaseOrderId?: string | null }) {
  const t = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useReceivingError();
  const unitLabel = useUnitLabel();

  const [lookups, setLookups] = useState<BillLookups | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState(initial?.supplier.id ?? '');
  const [poId, setPoId] = useState(initial?.purchaseOrder?.id ?? '');
  const [supplierRef, setSupplierRef] = useState(initial?.supplierRef ?? '');
  const [issueDate, setIssueDate] = useState(initial?.issueDate ?? todayIso());
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [lines, setLines] = useState<LineState[]>(
    () =>
      initial?.lines.map((l) => ({
        key: nextKey(),
        purchaseOrderLineId: l.purchaseOrderLineId,
        product: l.product,
        poInfo: l.purchaseOrderLineId && l.unit ? unitLabel(l.unit, l.unitFactor) : null,
        description: l.description,
        quantity: trimZeros(l.quantity),
        unitPrice: trimZeros(l.unitPrice),
        discountPct: trimZeros(l.discountPct),
        taxRateId: l.taxRateId ?? '',
        fallbackRate: l.taxRate,
      })) ?? [],
  );
  const [prefillNote, setPrefillNote] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    api<BillLookups>('/invoicing/bills/lookups')
      .then(setLookups)
      .catch((e) => setLoadError(errorText(e)));
  }, [errorText]);

  async function loadPo(id: string) {
    setPoId(id);
    setPrefillNote(null);
    if (!id) {
      setLines((ls) => ls.filter((l) => !l.purchaseOrderLineId));
      return;
    }
    try {
      const pre = await api<BillPoPrefill>(`/invoicing/bills/from-po/${id}`);
      setSupplierId(pre.supplier.id);
      const poLines: LineState[] = pre.lines.map((l) => ({
        key: nextKey(),
        purchaseOrderLineId: l.purchaseOrderLineId,
        product: l.product,
        poInfo: `${t('bills.lines.poLine', { no: l.lineNo })} · ${unitLabel(l.unit, l.unitFactor)} · ${t('bills.lines.received', {
          received: f.qty(l.receivedQty),
          billed: f.qty(l.billedQty),
        })}`,
        description: l.product.name,
        quantity: l.proposedQty,
        unitPrice: trimZeros(l.unitPrice),
        discountPct: trimZeros(l.discountPct),
        taxRateId: '',
        fallbackRate: l.taxRate,
      }));
      setLines((ls) => [...poLines, ...ls.filter((l) => !l.purchaseOrderLineId)]);
      setPrefillNote(
        pre.lines.length ? t('bills.form.poLoaded', { number: pre.purchaseOrder.number }) : t('bills.form.noPoLines'),
      );
    } catch (e) {
      setFormError(errorText(e));
    }
  }

  // Preload from ?purchaseOrderId= (create mode only).
  useEffect(() => {
    if (!initial && purchaseOrderId) void loadPo(purchaseOrderId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [purchaseOrderId, initial]);

  const supplier = lookups?.suppliers.find((s) => s.id === supplierId);
  const pos = (lookups?.purchaseOrders ?? []).filter((p) => !supplierId || p.supplierId === supplierId);
  const rateOf = (l: LineState) =>
    l.taxRateId ? Number(lookups?.taxRates.find((r) => r.id === l.taxRateId)?.rate ?? 0) : l.purchaseOrderLineId ? Number(l.fallbackRate) : 0;

  const dueDate = useMemo(() => {
    if (!supplier || !issueDate) return null;
    const d = new Date(`${issueDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + supplier.paymentTermDays);
    return d.toISOString().slice(0, 10);
  }, [supplier, issueDate]);

  const errors = (l: LineState) => {
    const e: Partial<Record<'quantity' | 'unitPrice' | 'discountPct' | 'description', string>> = {};
    const q = normaliseDecimal(l.quantity);
    if (!DECIMAL.test(q) || toUnits(q) <= 0n) e.quantity = tc('form.positive');
    const p = normaliseDecimal(l.unitPrice);
    if (p === '') {
      if (!l.purchaseOrderLineId && !l.product) e.unitPrice = t('bills.form.priceRequired');
    } else if (!DECIMAL.test(p)) e.unitPrice = t('bills.form.invalid');
    const d = normaliseDecimal(l.discountPct);
    if (d !== '' && !PERCENT.test(d)) e.discountPct = t('bills.form.invalid');
    if (!l.purchaseOrderLineId && !l.product && !l.description.trim()) e.description = t('bills.form.descriptionRequired');
    return e;
  };

  const estimate = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    for (const l of lines) {
      const q = Number(normaliseDecimal(l.quantity)) || 0;
      const p = Number(normaliseDecimal(l.unitPrice)) || 0;
      const d = Number(normaliseDecimal(l.discountPct)) || 0;
      const s = round2(q * p * (1 - d / 100));
      subtotal += s;
      tax += round2((s * rateOf(l)) / 100);
    }
    return { subtotal: round2(subtotal), tax: round2(tax), total: round2(subtotal + tax) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, lookups]);

  const update = (key: string, patch: Partial<LineState>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function addProduct(p: BillProductOption) {
    setLines((ls) => [
      ...ls,
      {
        key: nextKey(),
        purchaseOrderLineId: null,
        product: { id: p.id, sku: p.sku, name: p.name },
        poInfo: null,
        description: p.name,
        quantity: '1',
        unitPrice: trimZeros(p.purchasePrice),
        discountPct: '0',
        taxRateId: p.taxRateId ?? '',
        fallbackRate: p.taxRate,
      },
    ]);
  }

  function addFree() {
    setLines((ls) => [
      ...ls,
      {
        key: nextKey(),
        purchaseOrderLineId: null,
        product: null,
        poInfo: null,
        description: '',
        quantity: '1',
        unitPrice: '',
        discountPct: '0',
        taxRateId: lookups?.taxRates.find((r) => r.isDefault)?.id ?? '',
        fallbackRate: '0',
      },
    ]);
  }

  async function submit() {
    setSubmitted(true);
    setFormError(null);
    if (!supplierId) return setFormError(t('bills.form.needSupplier'));
    if (lines.length === 0) return setFormError(t('bills.form.needLine'));
    if (lines.some((l) => Object.keys(errors(l)).length > 0)) return;
    const body: BillInput = {
      supplierId,
      purchaseOrderId: poId || null,
      supplierRef: supplierRef.trim() || null,
      issueDate,
      notes: notes.trim() || null,
      lines: lines.map((l) => ({
        purchaseOrderLineId: l.purchaseOrderLineId,
        productId: l.product?.id ?? null,
        description: l.description.trim() || null,
        quantity: normaliseDecimal(l.quantity),
        ...(normaliseDecimal(l.unitPrice) !== '' ? { unitPrice: normaliseDecimal(l.unitPrice) } : {}),
        ...(normaliseDecimal(l.discountPct) !== '' ? { discountPct: normaliseDecimal(l.discountPct) } : {}),
        taxRateId: l.taxRateId || null,
      })),
    };
    setBusy(true);
    try {
      const saved = initial
        ? await api<BillDetail>(`/invoicing/bills/${initial.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api<BillDetail>('/invoicing/bills', { method: 'POST', body: JSON.stringify(body) });
      toast.success(initial ? t('bills.form.saved') : t('bills.form.created'));
      router.push(`/invoicing/bills/${saved.id}`);
    } catch (e) {
      setFormError(errorText(e));
      setBusy(false);
    }
  }

  if (loadError) return <Alert tone="error">{loadError}</Alert>;
  if (!lookups) return <Spinner label={tc('labels.loading')} />;

  const title = initial ? t('bills.editTitle') : t('bills.newTitle');
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[
          { label: t('bills.title'), href: '/invoicing/bills' },
          ...(initial?.number ? [{ label: initial.number, href: `/invoicing/bills/${initial.id}`, ltr: true }] : []),
          { label: title },
        ]}
        title={title}
        actions={
          <>
            <Button variant="secondary" href={initial ? `/invoicing/bills/${initial.id}` : '/invoicing/bills'}>
              {tc('actions.cancel')}
            </Button>
            <Button loading={busy} onClick={submit}>
              {initial ? t('bills.form.submitEdit') : t('bills.form.submitCreate')}
            </Button>
          </>
        }
      />
      {formError && <Alert tone="error">{formError}</Alert>}

      <Card>
        <CardHeader title={t('bills.sections.info')} />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('bills.fields.supplier')} required error={submitted && !supplierId ? t('bills.form.needSupplier') : undefined}>
              <Select
                value={supplierId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  if (poId && lookups.purchaseOrders.find((p) => p.id === poId)?.supplierId !== e.target.value) {
                    void loadPo('');
                  }
                }}
              >
                <option value="">{t('bills.form.chooseSupplier')}</option>
                {lookups.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('bills.form.choosePo')}>
              <Select value={poId} onChange={(e) => void loadPo(e.target.value)}>
                <option value="">{t('bills.form.noPo')}</option>
                {pos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.number}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('bills.fields.supplierRef')} hint={t('bills.fields.supplierRefHint')}>
              <Input dir="ltr" value={supplierRef} maxLength={100} onChange={(e) => setSupplierRef(e.target.value)} />
            </Field>
            <Field
              label={t('bills.fields.issueDate')}
              required
              hint={dueDate && supplier ? t('bills.form.dueHint', { date: f.date(dueDate), days: supplier.paymentTermDays }) : undefined}
            >
              <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value || todayIso())} />
            </Field>
            <Field label={t('bills.fields.notes')} className="sm:col-span-2">
              <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        </CardBody>
      </Card>

      {prefillNote && <Alert tone="info">{prefillNote}</Alert>}

      <div className="grid gap-6 xl:grid-cols-4">
        <Card className="overflow-hidden xl:col-span-3">
          <CardHeader title={t('bills.sections.lines')} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case">
                <tr>
                  <th className="h-10 px-3 text-start">{t('bills.lines.product')}</th>
                  <th className="h-10 px-3 text-end">{t('bills.lines.qty')}</th>
                  <th className="h-10 px-3 text-end">{t('bills.lines.unitPrice')}</th>
                  <th className="h-10 px-3 text-end">{t('bills.lines.discount')}</th>
                  <th className="h-10 px-3 text-start">{t('bills.lines.tax')}</th>
                  <th className="h-10 px-3 text-end">{t('bills.lines.amount')}</th>
                  <th className="h-10 px-3">
                    <span className="sr-only">{tc('labels.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const e = submitted ? errors(l) : {};
                  const q = Number(normaliseDecimal(l.quantity)) || 0;
                  const p = Number(normaliseDecimal(l.unitPrice)) || 0;
                  const d = Number(normaliseDecimal(l.discountPct)) || 0;
                  const free = !l.product && !l.purchaseOrderLineId;
                  return (
                    <tr key={l.key} className="border-t border-slate-100 align-top">
                      <td className="min-w-56 px-3 py-2">
                        {free ? (
                          <Field label={t('bills.lines.description')} hideLabel error={e.description}>
                            <Input
                              value={l.description}
                              maxLength={500}
                              placeholder={t('bills.lines.description')}
                              onChange={(ev) => update(l.key, { description: ev.target.value })}
                            />
                          </Field>
                        ) : (
                          <div>
                            <div className="font-medium text-slate-900">{l.product?.name ?? l.description}</div>
                            <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
                              {l.product?.sku}
                            </div>
                            {l.poInfo && <div className="text-xs text-slate-500">{l.poInfo}</div>}
                          </div>
                        )}
                      </td>
                      <td className="w-28 px-3 py-2">
                        <Field label={`${t('bills.lines.qty')} ${i + 1}`} hideLabel error={e.quantity}>
                          <Input numeric value={l.quantity} onChange={(ev) => update(l.key, { quantity: ev.target.value })} />
                        </Field>
                      </td>
                      <td className="w-32 px-3 py-2">
                        <Field label={`${t('bills.lines.unitPrice')} ${i + 1}`} hideLabel error={e.unitPrice}>
                          <Input numeric value={l.unitPrice} onChange={(ev) => update(l.key, { unitPrice: ev.target.value })} />
                        </Field>
                      </td>
                      <td className="w-24 px-3 py-2">
                        <Field label={`${t('bills.lines.discount')} ${i + 1}`} hideLabel error={e.discountPct}>
                          <Input numeric value={l.discountPct} onChange={(ev) => update(l.key, { discountPct: ev.target.value })} />
                        </Field>
                      </td>
                      <td className="w-36 px-3 py-2">
                        <Field label={`${t('bills.lines.tax')} ${i + 1}`} hideLabel>
                          <Select value={l.taxRateId} onChange={(ev) => update(l.key, { taxRateId: ev.target.value })}>
                            <option value="">
                              {l.purchaseOrderLineId ? `${f.number(l.fallbackRate)} %` : t('bills.lines.noTax')}
                            </option>
                            {lookups.taxRates.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </td>
                      <td className="px-3 py-2 text-end font-medium whitespace-nowrap tabular-nums">
                        <div className="flex h-11 items-center justify-end pointer-fine:h-10">
                          {f.money(round2(q * p * (1 - d / 100)))}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          icon={Trash2}
                          aria-label={t('bills.lines.remove', { no: i + 1 })}
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 border-t border-slate-100 p-4 md:flex-row md:items-center">
            <BillProductPicker onPick={addProduct} />
            <Button variant="secondary" icon={Plus} onClick={addFree}>
              {t('bills.lines.addFree')}
            </Button>
          </div>
        </Card>
        <Card className="h-fit">
          <CardHeader title={t('bills.sections.totals')} />
          <CardBody>
            <dl className="space-y-2 text-sm">
              <TotalRow label={t('bills.totals.subtotal')} value={f.money(estimate.subtotal)} />
              <TotalRow label={t('bills.totals.tax')} value={f.money(estimate.tax)} />
              <TotalRow label={t('bills.totals.total')} value={f.money(estimate.total)} strong />
            </dl>
            <p className="mt-3 text-xs text-slate-500">{t('bills.form.estimate')}</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
