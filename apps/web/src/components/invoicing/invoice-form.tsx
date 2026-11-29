'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PackageSearch, Plus, Search, Trash2 } from 'lucide-react';
import type {
  InvoiceableOrder,
  InvoiceableOrderOption,
  InvoiceCustomerOption,
  InvoiceDetail,
  InvoiceDiscountType,
  InvoiceInput,
  InvoiceLookups,
  InvoiceProductOption,
} from '@erp/shared';
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea, useToast } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { InfoRow, errorDetail, isDecimal, normaliseDecimal, useInvoiceError } from './shared';

type Source = 'manual' | 'order';

interface FormLine {
  key: string;
  kind: 'order' | 'product' | 'free';
  salesOrderLineId?: string;
  productId?: string;
  sku?: string;
  description: string;
  unitCode?: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRateId: string;
  taxRate: string;
  /** Order lines: max invoiceable quantity */
  max?: string;
  delivered?: string;
  invoiced?: string;
}

let seq = 0;
const newKey = () => `il${++seq}`;
const today = () => new Date().toISOString().slice(0, 10);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Same rules as the server (document-totals.ts), in floating point: display only. */
function estimate(lines: FormLine[], type: InvoiceDiscountType | '', value: string) {
  const subs = lines.map((l) => r2(Number(l.quantity || 0) * Number(l.unitPrice || 0) * (1 - Number(l.discountPct || 0) / 100)));
  const subtotal = subs.reduce((a, b) => a + b, 0);
  const v = Number(value || 0);
  const docDisc = !type || subtotal <= 0 ? 0 : type === 'PERCENT' ? r2((subtotal * v) / 100) : Math.min(v, subtotal);
  const tax = lines.reduce((sum, l, i) => {
    const share = subtotal > 0 ? (docDisc * subs[i]) / subtotal : 0;
    return sum + r2(((subs[i] - share) * Number(l.taxRate || 0)) / 100);
  }, 0);
  const net = subtotal - docDisc;
  return { subs, subtotal, docDisc, net, tax, total: net + tax };
}

function orderLines(o: InvoiceableOrder): FormLine[] {
  return o.lines
    .filter((l) => Number(l.invoiceable) > 0)
    .map((l) => ({
      key: newKey(),
      kind: 'order',
      salesOrderLineId: l.salesOrderLineId,
      productId: l.product.id,
      sku: l.product.sku,
      description: l.product.name,
      unitCode: l.unitCode,
      quantity: l.invoiceable,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      taxRateId: '',
      taxRate: l.taxRate,
      max: l.invoiceable,
      delivered: l.delivered,
      invoiced: l.invoiced,
    }));
}

function fromDetail(inv: InvoiceDetail): FormLine[] {
  return inv.lines.map((l) => ({
    key: newKey(),
    kind: l.salesOrderLineId ? 'order' : l.product ? 'product' : 'free',
    salesOrderLineId: l.salesOrderLineId ?? undefined,
    productId: l.product?.id,
    sku: l.product?.sku,
    description: l.description,
    unitCode: l.unitCode ?? undefined,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPct: l.discountPct,
    taxRateId: l.taxRateId ?? '',
    taxRate: l.taxRate,
    max: l.maxQuantity ?? undefined,
  }));
}

export function InvoiceForm({ initial, salesOrderId }: { initial?: InvoiceDetail; salesOrderId?: string }) {
  const t = useT('invoicing');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useInvoiceError();

  const [lookups, setLookups] = useState<InvoiceLookups | null>(null);
  const [source, setSource] = useState<Source>(initial ? (initial.salesOrder ? 'order' : 'manual') : salesOrderId ? 'order' : 'manual');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customers, setCustomers] = useState<InvoiceCustomerOption[]>([]);
  const [customerId, setCustomerId] = useState(initial?.customer.id ?? '');
  const [orderQuery, setOrderQuery] = useState('');
  const [orders, setOrders] = useState<InvoiceableOrderOption[]>([]);
  const [orderId, setOrderId] = useState(initial?.salesOrder?.id ?? salesOrderId ?? '');
  const [order, setOrder] = useState<InvoiceableOrder | null>(null);
  const [issueDate, setIssueDate] = useState(initial?.issueDate ?? today());
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [discountType, setDiscountType] = useState<InvoiceDiscountType | ''>(initial?.discountType ?? '');
  const [discountValue, setDiscountValue] = useState(initial?.discountType ? initial.discountValue : '0');
  const [lines, setLines] = useState<FormLine[]>(initial ? fromDetail(initial) : []);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; detail?: string } | null>(null);

  // Product search
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<InvoiceProductOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  const editing = Boolean(initial);

  useEffect(() => {
    api<InvoiceLookups>('/invoicing/invoices/lookups')
      .then(setLookups)
      .catch((e) => setError({ text: errorText(e) }));
  }, [errorText]);

  // Customer search (manual source)
  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      const params = new URLSearchParams();
      if (customerQuery.trim()) params.set('search', customerQuery.trim());
      api<InvoiceCustomerOption[]>(`/invoicing/invoices/customer-options?${params}`)
        .then((r) => {
          if (cancelled) return;
          if (initial && !r.some((c) => c.id === initial.customer.id)) r = [initial.customer, ...r];
          setCustomers(r);
        })
        .catch(() => !cancelled && setCustomers([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [customerQuery, initial]);

  // Order search (order source, new invoice only)
  useEffect(() => {
    if (source !== 'order' || editing) return;
    let cancelled = false;
    const id = setTimeout(() => {
      const params = new URLSearchParams();
      if (orderQuery.trim()) params.set('search', orderQuery.trim());
      api<InvoiceableOrderOption[]>(`/invoicing/invoices/invoiceable-orders?${params}`)
        .then((r) => !cancelled && setOrders(r))
        .catch(() => !cancelled && setOrders([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [orderQuery, source, editing]);

  // Selected order → invoiceable lines
  useEffect(() => {
    if (source !== 'order' || !orderId || editing) {
      setOrder(null);
      return;
    }
    let cancelled = false;
    api<InvoiceableOrder>(`/invoicing/invoices/invoiceable/${orderId}`)
      .then((o) => {
        if (cancelled) return;
        setOrder(o);
        setCustomerId(o.customer.id);
        setCustomers((cs) => (cs.some((c) => c.id === o.customer.id) ? cs : [o.customer, ...cs]));
        setLines(orderLines(o));
        // Same conversion as the server: the order discount becomes a percentage of its subtotal.
        const v = Number(o.discountValue);
        const sub = Number(o.subtotal);
        if (o.discountType === 'PERCENT' && v > 0) {
          setDiscountType('PERCENT');
          setDiscountValue(o.discountValue);
        } else if (o.discountType === 'AMOUNT' && v > 0 && sub > 0) {
          setDiscountType('PERCENT');
          setDiscountValue(String(Math.round((Math.min(v, sub) * 100 * 10000) / sub) / 10000));
        } else {
          setDiscountType('');
          setDiscountValue('0');
        }
      })
      .catch((e) => !cancelled && setError({ text: errorText(e) }));
    return () => {
      cancelled = true;
    };
  }, [orderId, source, editing, errorText]);

  useEffect(() => {
    if (!query.trim()) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      setSearching(true);
      api<InvoiceProductOption[]>(`/invoicing/invoices/product-options?search=${encodeURIComponent(query.trim())}`)
        .then((r) => !cancelled && setOptions(r))
        .catch(() => !cancelled && setOptions([]))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  function changeSource(s: Source) {
    setSource(s);
    setLines([]);
    setOrderId('');
    setOrder(null);
    if (s === 'order') setCustomerId('');
    setError(null);
  }

  function addProduct(p: InvoiceProductOption) {
    setLines((ls) => [
      ...ls,
      {
        key: newKey(),
        kind: 'product',
        productId: p.id,
        sku: p.sku,
        description: p.name,
        unitCode: p.baseUnitCode,
        quantity: '1',
        unitPrice: p.salePrice,
        discountPct: '0',
        taxRateId: p.taxRateId ?? '',
        taxRate: p.taxRate,
      },
    ]);
    setQuery('');
    setOptions([]);
    setOpen(false);
  }

  function addFreeLine() {
    const def = lookups?.taxRates.find((x) => x.id === lookups.defaultTaxRateId);
    setLines((ls) => [
      ...ls,
      {
        key: newKey(),
        kind: 'free',
        description: '',
        quantity: '1',
        unitPrice: '0',
        discountPct: '0',
        taxRateId: def?.id ?? '',
        taxRate: def?.rate ?? '0',
      },
    ]);
  }

  const update = (key: string, patch: Partial<FormLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function changeTax(l: FormLine, id: string) {
    const r = lookups?.taxRates.find((x) => x.id === id);
    update(l.key, { taxRateId: id, taxRate: r?.rate ?? '0' });
  }

  const norm = (l: FormLine): FormLine => ({
    ...l,
    quantity: normaliseDecimal(l.quantity),
    unitPrice: normaliseDecimal(l.unitPrice),
    discountPct: normaliseDecimal(l.discountPct),
  });
  const est = useMemo(
    () => estimate(lines.map(norm), discountType, normaliseDecimal(discountValue)),
    [lines, discountType, discountValue],
  );

  const lineInvalid = (raw: FormLine) => {
    const l = norm(raw);
    return {
      quantity: !isDecimal(l.quantity, false) || (l.max != null && Number(l.quantity) > Number(l.max)),
      unitPrice: !isDecimal(l.unitPrice),
      discountPct: !isDecimal(l.discountPct) || Number(l.discountPct) > 100,
      description: l.kind === 'free' && !l.description.trim(),
    };
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError(null);
    if (source === 'order' && !orderId) return setError({ text: t('invoices.form.orderRequired') });
    if (!customerId) return setError({ text: t('invoices.form.customerRequired') });
    if (!lines.length) return setError({ text: t('invoices.form.noLines') });
    if (lines.some((l) => Object.values(lineInvalid(l)).some(Boolean))) return setError({ text: t('invoices.form.invalidLines') });
    const dv = normaliseDecimal(discountValue);
    if (discountType && !isDecimal(dv)) return setError({ text: tc('form.invalidNumber') });

    const body: InvoiceInput = {
      issueDate,
      dueDate: dueDate || null,
      notes: notes.trim() || null,
      discountType: discountType || null,
      discountValue: discountType ? dv : '0',
      lines: lines.map(norm).map((l) =>
        l.kind === 'order'
          ? { salesOrderLineId: l.salesOrderLineId, quantity: l.quantity }
          : {
              productId: l.kind === 'product' ? l.productId : null,
              description: l.description.trim() || undefined,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              discountPct: l.discountPct || '0',
              taxRateId: l.taxRateId || null,
            },
      ),
    };
    if (!editing) {
      if (source === 'order') body.salesOrderId = orderId;
      else body.customerId = customerId;
    } else if (!initial?.salesOrder) {
      body.customerId = customerId;
    }
    setSaving(true);
    try {
      const saved = await api<InvoiceDetail>(initial ? `/invoicing/invoices/${initial.id}` : '/invoicing/invoices', {
        method: initial ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      toast.success(initial ? tc('toast.saved') : tc('toast.created'));
      router.push(`/invoicing/invoices/${saved.id}`);
    } catch (err) {
      setError({ text: errorText(err), detail: errorDetail(err) });
      setSaving(false);
    }
  }

  const sourceLocked = editing;
  const nothingToInvoice = source === 'order' && order != null && !editing && order.lines.every((l) => Number(l.invoiceable) <= 0);

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {error && (
        <Alert tone="error">
          {error.text}
          {error.detail && error.detail !== error.text && <div className="mt-1 text-xs opacity-80">{error.detail}</div>}
        </Alert>
      )}

      <Card>
        <CardHeader title={t('invoices.form.header')} />
        <CardBody className="space-y-4">
          {!sourceLocked && (
            <fieldset>
              <legend className="mb-1.5 block text-sm font-medium text-slate-700">{t('invoices.form.source')}</legend>
              <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-1" role="radiogroup">
                {(['manual', 'order'] as const).map((s) => (
                  <label
                    key={s}
                    className={
                      'flex h-11 cursor-pointer items-center rounded-md px-3 text-sm font-medium pointer-fine:h-9 has-focus-visible:outline-2 has-focus-visible:outline-focus ' +
                      (source === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900')
                    }
                  >
                    <input type="radio" name="source" value={s} checked={source === s} onChange={() => changeSource(s)} className="sr-only" />
                    {s === 'manual' ? t('invoices.form.sourceManual') : t('invoices.form.sourceOrder')}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {source === 'order' ? (
              editing ? (
                <Field label={t('invoices.form.order')} className="sm:col-span-2">
                  <Input value={initial?.salesOrder?.number ?? ''} disabled dir="ltr" />
                </Field>
              ) : (
                <>
                  <Field label={t('invoices.form.order')} hideLabel={false} className="sm:col-span-2">
                    <div className="relative">
                      <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        type="search"
                        value={orderQuery}
                        onChange={(e) => setOrderQuery(e.target.value)}
                        placeholder={t('invoices.form.searchOrder')}
                        className="ps-9"
                      />
                    </div>
                  </Field>
                  <Field
                    label={t('invoices.form.chooseOrder')}
                    required
                    error={submitted && !orderId ? tc('form.required') : undefined}
                    className="sm:col-span-2"
                  >
                    <Select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                      <option value="">{orders.length ? t('invoices.form.chooseOrder') : t('invoices.form.noOrders')}</option>
                      {order && !orders.some((o) => o.id === order.id) && (
                        <option value={order.id}>
                          {order.number} — {order.customer.name}
                        </option>
                      )}
                      {orders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.number} — {o.customer.name} ·{' '}
                          {o.invoiceableLines > 0
                            ? t('invoices.form.linesLeft', { count: o.invoiceableLines })
                            : t('invoices.form.nothingLeft')}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </>
              )
            ) : (
              <>
                <Field label={t('invoices.form.searchCustomer')} hideLabel className="sm:col-span-2 sm:self-end">
                  <div className="relative">
                    <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="search"
                      value={customerQuery}
                      onChange={(e) => setCustomerQuery(e.target.value)}
                      placeholder={t('invoices.form.searchCustomer')}
                      className="ps-9"
                    />
                  </div>
                </Field>
                <Field
                  label={t('invoices.form.customer')}
                  required
                  error={submitted && !customerId ? tc('form.required') : undefined}
                  className="sm:col-span-2"
                >
                  <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                    <option value="">{t('invoices.form.chooseCustomer')}</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            {source === 'order' && (order || initial) && (
              <Field label={t('invoices.form.customer')} className="sm:col-span-2">
                <Input value={order?.customer.name ?? initial?.customer.name ?? ''} disabled />
              </Field>
            )}
            <Field label={t('invoices.form.issueDate')} required>
              <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            </Field>
            <Field label={t('invoices.form.dueDate')} hint={t('invoices.form.dueDateHint')}>
              <Input type="date" value={dueDate} min={issueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label={t('invoices.form.notes')} className="sm:col-span-2">
              <Textarea rows={1} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className="min-h-11" />
            </Field>
          </div>
        </CardBody>
      </Card>

      {nothingToInvoice && <Alert tone="warning">{t('invoices.form.nothingToInvoice')}</Alert>}

      <Card>
        <CardHeader title={t('invoices.form.lines')} description={source === 'order' ? t('invoices.form.orderHint') : undefined} />
        <CardBody className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div ref={pickerRef} className="relative flex-1">
              <Field label={t('invoices.form.addProduct')} hideLabel>
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="search"
                    role="combobox"
                    aria-expanded={open && query.trim() !== ''}
                    aria-controls="invoice-product-options"
                    aria-autocomplete="list"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setOpen(false);
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (options.length === 1) addProduct(options[0]);
                      }
                    }}
                    placeholder={t('invoices.form.searchProduct')}
                    className="ps-9"
                  />
                </div>
              </Field>
              {open && query.trim() !== '' && (
                <ul
                  id="invoice-product-options"
                  role="listbox"
                  className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                >
                  {searching && !options.length && <li className="px-3 py-2 text-sm text-slate-500">{tc('labels.loading')}</li>}
                  {!searching && !options.length && <li className="px-3 py-2 text-sm text-slate-500">{t('invoices.form.noProduct')}</li>}
                  {options.map((p) => (
                    <li key={p.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        onClick={() => addProduct(p)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900">{p.name}</span>
                          <span dir="ltr" className="block text-start text-xs text-slate-500">
                            {p.sku}
                          </span>
                        </span>
                        <span className="shrink-0 text-end font-medium text-slate-900 tabular-nums">{f.money(p.salePrice)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Button variant="secondary" icon={Plus} onClick={addFreeLine}>
              {t('invoices.form.addFreeLine')}
            </Button>
          </div>

          {lines.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
              <PackageSearch aria-hidden className="size-6 text-slate-400" />
              {t('invoices.form.noLines')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="h-10 px-2 text-start">{t('invoices.form.product')}</th>
                    <th className="h-10 w-28 px-2 text-end">{t('invoices.form.quantity')}</th>
                    <th className="h-10 w-28 px-2 text-end">{t('invoices.form.unitPrice')}</th>
                    <th className="h-10 w-20 px-2 text-end">{t('invoices.form.discountPct')}</th>
                    <th className="h-10 w-32 px-2 text-start">{t('invoices.form.tax')}</th>
                    <th className="h-10 w-28 px-2 text-end">{t('invoices.form.lineTotal')}</th>
                    <th className="h-10 w-12 px-2">
                      <span className="sr-only">{tc('labels.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const bad = submitted ? lineInvalid(l) : { quantity: false, unitPrice: false, discountPct: false, description: false };
                    const n = i + 1;
                    const fixed = l.kind === 'order';
                    return (
                      <tr key={l.key} className="border-t border-slate-100 align-top">
                        <td className="px-2 py-2">
                          {l.kind === 'free' ? (
                            <Input
                              aria-label={`${t('invoices.form.description')} ${n}`}
                              invalid={bad.description}
                              value={l.description}
                              maxLength={500}
                              placeholder={t('invoices.form.description')}
                              onChange={(e) => update(l.key, { description: e.target.value })}
                            />
                          ) : (
                            <>
                              <div className="font-medium text-slate-900">{l.description}</div>
                              <div className="text-xs text-slate-500">
                                <span dir="ltr">{l.sku}</span>
                                {fixed && (
                                  <>
                                    {' · '}
                                    {t('invoices.form.fromOrder')}
                                    {l.delivered != null && (
                                      <>
                                        {' · '}
                                        {t('invoices.form.delivered')} {f.qty(l.delivered)} · {t('invoices.form.invoiced')} {f.qty(l.invoiced ?? '0')}
                                      </>
                                    )}
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            numeric
                            aria-label={`${t('invoices.form.quantity')} ${n}`}
                            invalid={bad.quantity}
                            value={l.quantity}
                            onChange={(e) => update(l.key, { quantity: e.target.value })}
                          />
                          {(l.unitCode || l.max != null) && (
                            <div className="mt-1 text-end text-xs text-slate-500">
                              {l.unitCode && <span dir="ltr">{l.unitCode}</span>}
                              {l.max != null && <> · {t('invoices.form.max', { qty: f.qty(l.max) })}</>}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {fixed ? (
                            <div className="py-2.5 text-end text-slate-700 tabular-nums">{f.money(l.unitPrice)}</div>
                          ) : (
                            <Input
                              numeric
                              aria-label={`${t('invoices.form.unitPrice')} ${n}`}
                              invalid={bad.unitPrice}
                              value={l.unitPrice}
                              onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                            />
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {fixed ? (
                            <div className="py-2.5 text-end text-slate-700 tabular-nums">{Number(l.discountPct) ? f.number(l.discountPct) : '—'}</div>
                          ) : (
                            <Input
                              numeric
                              aria-label={`${t('invoices.form.discountPct')} ${n}`}
                              invalid={bad.discountPct}
                              value={l.discountPct}
                              onChange={(e) => update(l.key, { discountPct: e.target.value })}
                            />
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {fixed || !lookups?.taxRates.length ? (
                            <div className="py-2.5 text-end text-slate-700 tabular-nums">{f.number(l.taxRate)} %</div>
                          ) : (
                            <Select aria-label={`${t('invoices.form.tax')} ${n}`} value={l.taxRateId} onChange={(e) => changeTax(l, e.target.value)}>
                              {!l.taxRateId && <option value="">{f.number(l.taxRate)} %</option>}
                              {lookups.taxRates.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </Select>
                          )}
                        </td>
                        <td className="px-2 py-3 text-end font-medium text-slate-900 tabular-nums">{f.money(est.subs[i])}</td>
                        <td className="px-2 py-2">
                          <Button
                            variant="ghost"
                            size="icon"
                            icon={Trash2}
                            aria-label={t('invoices.form.removeLine', { n })}
                            onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="ms-auto w-full max-w-md">
        <CardHeader title={t('invoices.detail.totals')} />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('invoices.form.docDiscount')}>
              <Select value={discountType} onChange={(e) => setDiscountType(e.target.value as InvoiceDiscountType | '')}>
                <option value="">{t('invoices.form.discountNone')}</option>
                <option value="PERCENT">{t('invoices.form.discountPercent')}</option>
                <option value="AMOUNT">{t('invoices.form.discountAmount')}</option>
              </Select>
            </Field>
            <Field label={t('invoices.form.discountValue')}>
              <Input numeric value={discountValue} disabled={!discountType} onChange={(e) => setDiscountValue(e.target.value)} />
            </Field>
          </div>
          <dl className="divide-y divide-slate-100">
            <InfoRow label={tc('labels.subtotal')}>{f.money(est.subtotal)}</InfoRow>
            {est.docDisc > 0 && <InfoRow label={t('invoices.detail.discount')}><span dir="ltr">−{f.money(est.docDisc)}</span></InfoRow>}
            <InfoRow label={t('invoices.detail.net')}>{f.money(est.net)}</InfoRow>
            <InfoRow label={t('invoices.detail.tax')}>{f.money(est.tax)}</InfoRow>
            <InfoRow label={t('invoices.detail.total')} strong>
              {f.money(est.total)} {lookups?.currency}
            </InfoRow>
          </dl>
          <p className="text-xs text-slate-500">{t('invoices.form.estimate')}</p>
        </CardBody>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <Button variant="secondary" href={initial ? `/invoicing/invoices/${initial.id}` : '/invoicing/invoices'}>
          {tc('actions.cancel')}
        </Button>
        <Button type="submit" loading={saving} disabled={nothingToInvoice}>
          {t('invoices.form.save')}
        </Button>
      </div>
    </form>
  );
}
