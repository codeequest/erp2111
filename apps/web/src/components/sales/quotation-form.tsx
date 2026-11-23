'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PackageSearch, Search, Trash2 } from 'lucide-react';
import type {
  CustomerListItem,
  Paginated,
  SalesDiscountType,
  SalesOrderDetail,
  SalesOrderLookups,
  SalesProductOption,
  SalesQuotationInput,
} from '@erp/shared';
import { Alert, Button, Card, CardBody, CardHeader, Field, Input, Select, Textarea, useToast } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { InfoRow, isDecimal, normaliseDecimal, useSalesError } from './shared';

interface UnitChoice {
  id: string;
  code: string;
  factor: string;
  price: string;
}

interface FormLine {
  key: string;
  productId: string;
  sku: string;
  name: string;
  units: UnitChoice[];
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  onHand: string | null;
}

let seq = 0;
const newKey = () => `l${++seq}`;
const today = () => new Date().toISOString().slice(0, 10);

function fromOption(p: SalesProductOption): FormLine {
  return {
    key: newKey(),
    productId: p.id,
    sku: p.sku,
    name: p.name,
    units: p.units.map((u) => ({ id: u.id, code: u.code, factor: u.factor, price: u.price })),
    unitId: p.baseUnit.id,
    quantity: '1',
    unitPrice: p.units[0]?.price ?? p.salePrice,
    discountPct: '0',
    taxRate: p.taxRate,
    onHand: p.onHand,
  };
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Same rules as the server (document-totals.ts), in floating point: display only. */
function estimate(lines: FormLine[], type: SalesDiscountType | '', value: string) {
  const subs = lines.map((l) => r2(Number(l.quantity || 0) * Number(l.unitPrice || 0) * (1 - Number(l.discountPct || 0) / 100)));
  const subtotal = subs.reduce((a, b) => a + b, 0);
  const v = Number(value || 0);
  const docDisc = !type || subtotal <= 0 ? 0 : type === 'PERCENT' ? r2((subtotal * v) / 100) : Math.min(v, subtotal);
  const tax = lines.reduce((sum, l, i) => {
    const share = subtotal > 0 ? (docDisc * subs[i]) / subtotal : 0;
    return sum + r2(((subs[i] - share) * Number(l.taxRate || 0)) / 100);
  }, 0);
  const net = subtotal - docDisc;
  return { subs, docDisc, net, tax, total: net + tax };
}

export function QuotationForm({ initial, defaultCustomerId }: { initial?: SalesOrderDetail; defaultCustomerId?: string }) {
  const t = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = useSalesError();

  const [lookups, setLookups] = useState<SalesOrderLookups | null>(null);
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [customerId, setCustomerId] = useState(initial?.customer.id ?? defaultCustomerId ?? '');
  const [warehouseId, setWarehouseId] = useState(initial?.warehouse.id ?? '');
  const [orderDate, setOrderDate] = useState(initial?.orderDate ?? today());
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [discountType, setDiscountType] = useState<SalesDiscountType | ''>(initial?.discountType ?? '');
  const [discountValue, setDiscountValue] = useState(initial?.discountType ? initial.discountValue : '0');
  const [lines, setLines] = useState<FormLine[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Product search
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<SalesProductOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<SalesOrderLookups>('/sales/orders/lookups')
      .then((l) => {
        setLookups(l);
        setWarehouseId((w) => w || l.warehouses.find((x) => x.isDefault)?.id || l.warehouses[0]?.id || '');
      })
      .catch((e) => setError(errorText(e)));
    api<Paginated<CustomerListItem>>('/sales/customers?status=active&pageSize=100')
      .then((r) => {
        const list = r.items;
        // Keep the current customer even when not in the first page.
        if (initial && !list.some((c) => c.id === initial.customer.id)) {
          list.unshift({ ...initial.customer, phone: null, email: null, taxId: null, paymentTermDays: 0, isActive: true });
        }
        setCustomers(list);
      })
      .catch(() => setCustomers([]));
  }, [errorText, initial]);

  // Edit: rebuild the lines with the sale units of each product.
  useEffect(() => {
    if (!initial) return;
    let cancelled = false;
    Promise.all(
      [...new Set(initial.lines.map((l) => l.product.sku))].map((sku) =>
        api<SalesProductOption[]>(`/sales/orders/product-options?search=${encodeURIComponent(sku)}&warehouseId=${initial.warehouse.id}`).catch(() => []),
      ),
    ).then((res) => {
      if (cancelled) return;
      const byId = new Map(res.flat().map((p) => [p.id, p]));
      setLines(
        initial.lines.map((l) => {
          const p = byId.get(l.product.id);
          return {
            key: newKey(),
            productId: l.product.id,
            sku: l.product.sku,
            name: l.product.name,
            units: p?.units ?? [{ id: l.unit.id, code: l.unit.code, factor: l.unitFactor, price: l.unitPrice }],
            unitId: l.unit.id,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            taxRate: l.taxRate,
            onHand: p?.onHand ?? null,
          };
        }),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  useEffect(() => {
    if (!query.trim()) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      setSearching(true);
      const params = new URLSearchParams({ search: query.trim() });
      if (warehouseId) params.set('warehouseId', warehouseId);
      api<SalesProductOption[]>(`/sales/orders/product-options?${params}`)
        .then((r) => !cancelled && setOptions(r))
        .catch(() => !cancelled && setOptions([]))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, warehouseId]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  function addProduct(p: SalesProductOption) {
    setLines((ls) => [...ls, fromOption(p)]);
    setQuery('');
    setOptions([]);
    setOpen(false);
  }

  const update = (key: string, patch: Partial<FormLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function changeUnit(l: FormLine, unitId: string) {
    const u = l.units.find((x) => x.id === unitId);
    update(l.key, { unitId, unitPrice: u?.price ?? l.unitPrice });
  }

  const est = useMemo(() => estimate(lines, discountType, normaliseDecimal(discountValue)), [lines, discountType, discountValue]);

  const lineInvalid = (l: FormLine) => ({
    quantity: !isDecimal(normaliseDecimal(l.quantity), false),
    unitPrice: !isDecimal(normaliseDecimal(l.unitPrice)),
    discountPct: !isDecimal(normaliseDecimal(l.discountPct)) || Number(normaliseDecimal(l.discountPct)) > 100,
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError(null);
    if (!customerId) return setError(t('form.customerRequired'));
    if (!lines.length) return setError(t('form.noLines'));
    if (lines.some((l) => Object.values(lineInvalid(l)).some(Boolean))) return setError(t('form.invalidLines'));
    const dv = normaliseDecimal(discountValue);
    if (discountType && !isDecimal(dv)) return setError(tc('form.invalidNumber'));

    const body: SalesQuotationInput = {
      customerId,
      warehouseId: warehouseId || undefined,
      orderDate,
      validUntil: validUntil || null,
      discountType: discountType || null,
      discountValue: discountType ? dv : '0',
      notes: notes.trim() || null,
      lines: lines.map((l) => ({
        productId: l.productId,
        unitId: l.unitId,
        quantity: normaliseDecimal(l.quantity),
        unitPrice: normaliseDecimal(l.unitPrice),
        discountPct: normaliseDecimal(l.discountPct) || '0',
      })),
    };
    setSaving(true);
    try {
      const saved = await api<SalesOrderDetail>(initial ? `/sales/orders/${initial.id}` : '/sales/orders', {
        method: initial ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      toast.success(initial ? tc('toast.saved') : tc('toast.created'));
      router.push(`/sales/quotations/${saved.id}`);
    } catch (err) {
      setError(errorText(err, t('errors.notEditable')));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}

      <Card>
        <CardHeader title={t('form.header')} />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label={t('form.customer')} required error={submitted && !customerId ? tc('form.required') : undefined} className="sm:col-span-2">
              <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">{t('form.chooseCustomer')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('form.warehouse')} className="sm:col-span-2">
              <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {lookups?.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('form.orderDate')} required>
              <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
            </Field>
            <Field label={t('form.validUntil')}>
              <Input type="date" value={validUntil} min={orderDate} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
            <Field label={t('form.notes')} className="sm:col-span-2">
              <Textarea rows={1} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} className="min-h-11" />
            </Field>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('form.lines')} />
          <CardBody className="space-y-4">
            <div ref={pickerRef} className="relative">
              <Field label={t('form.addProduct')} hideLabel>
                <div className="relative">
                  <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    type="search"
                    role="combobox"
                    aria-expanded={open && query.trim() !== ''}
                    aria-controls="product-options"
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
                    placeholder={t('form.searchProduct')}
                    className="ps-9"
                  />
                </div>
              </Field>
              {open && query.trim() !== '' && (
                <ul
                  id="product-options"
                  role="listbox"
                  className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
                >
                  {searching && !options.length && <li className="px-3 py-2 text-sm text-slate-500">{tc('labels.loading')}</li>}
                  {!searching && !options.length && <li className="px-3 py-2 text-sm text-slate-500">{t('form.noProduct')}</li>}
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
                        <span className="shrink-0 text-end text-xs text-slate-600 tabular-nums">
                          <span className="block font-medium text-slate-900">{f.money(p.salePrice)}</span>
                          {t('form.onHand', { qty: `${f.qty(p.onHand)} ${p.baseUnit.code}` })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {lines.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                <PackageSearch aria-hidden className="size-6 text-slate-400" />
                {t('form.noLines')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="h-10 px-2 text-start">{t('form.product')}</th>
                      <th className="h-10 w-24 px-2 text-start">{t('form.unit')}</th>
                      <th className="h-10 w-24 px-2 text-end">{t('form.quantity')}</th>
                      <th className="h-10 w-28 px-2 text-end">{t('form.unitPrice')}</th>
                      <th className="h-10 w-20 px-2 text-end">{t('form.discountPct')}</th>
                      <th className="h-10 w-16 px-2 text-end">{t('form.taxRate')}</th>
                      <th className="h-10 w-28 px-2 text-end">{t('form.lineTotal')}</th>
                      <th className="h-10 w-12 px-2">
                        <span className="sr-only">{tc('labels.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => {
                      const bad = submitted ? lineInvalid(l) : { quantity: false, unitPrice: false, discountPct: false };
                      const n = i + 1;
                      return (
                        <tr key={l.key} className="border-t border-slate-100 align-top">
                          <td className="px-2 py-2">
                            <div className="font-medium text-slate-900">{l.name}</div>
                            <div className="text-xs text-slate-500">
                              <span dir="ltr">{l.sku}</span>
                              {l.onHand != null && <> · {t('form.onHand', { qty: f.qty(l.onHand) })}</>}
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <Select
                              aria-label={`${t('form.unit')} ${n}`}
                              value={l.unitId}
                              onChange={(e) => changeUnit(l, e.target.value)}
                              disabled={l.units.length < 2}
                            >
                              {l.units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.code}
                                  {u.factor !== '1' ? ` ×${f.qty(u.factor)}` : ''}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-2 py-2">
                            <Input
                              numeric
                              aria-label={`${t('form.quantity')} ${n}`}
                              aria-invalid={bad.quantity || undefined}
                              invalid={bad.quantity}
                              value={l.quantity}
                              onChange={(e) => update(l.key, { quantity: e.target.value })}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <Input
                              numeric
                              aria-label={`${t('form.unitPrice')} ${n}`}
                              invalid={bad.unitPrice}
                              value={l.unitPrice}
                              onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <Input
                              numeric
                              aria-label={`${t('form.discountPct')} ${n}`}
                              invalid={bad.discountPct}
                              value={l.discountPct}
                              onChange={(e) => update(l.key, { discountPct: e.target.value })}
                            />
                          </td>
                          <td className="px-2 py-3 text-end text-slate-600 tabular-nums">{f.number(l.taxRate)}</td>
                          <td className="px-2 py-3 text-end font-medium text-slate-900 tabular-nums">{f.money(est.subs[i])}</td>
                          <td className="px-2 py-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              icon={Trash2}
                              aria-label={t('form.removeLine', { n })}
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

        <Card className="h-fit">
          <CardHeader title={t('detail.totals')} />
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Field label={t('form.docDiscount')}>
                <Select value={discountType} onChange={(e) => setDiscountType(e.target.value as SalesDiscountType | '')}>
                  <option value="">{t('form.discountNone')}</option>
                  <option value="PERCENT">{t('form.discountPercent')}</option>
                  <option value="AMOUNT">{t('form.discountAmount')}</option>
                </Select>
              </Field>
              <Field label={t('form.discountValue')}>
                <Input numeric value={discountValue} disabled={!discountType} onChange={(e) => setDiscountValue(e.target.value)} />
              </Field>
            </div>
            <dl className="divide-y divide-slate-100">
              <InfoRow label={tc('labels.subtotal')}>{f.money(est.subs.reduce((a, b) => a + b, 0))}</InfoRow>
              {est.docDisc > 0 && <InfoRow label={t('detail.discount')}>−{f.money(est.docDisc)}</InfoRow>}
              <InfoRow label={t('detail.net')}>{f.money(est.net)}</InfoRow>
              <InfoRow label={t('detail.tax')}>{f.money(est.tax)}</InfoRow>
              <InfoRow label={t('detail.total')} strong>
                {f.money(est.total)} {lookups?.currency}
              </InfoRow>
            </dl>
            <p className="text-xs text-slate-500">{t('form.estimate')}</p>
          </CardBody>
        </Card>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <Button variant="secondary" href={initial ? `/sales/quotations/${initial.id}` : '/sales/quotations'}>
          {tc('actions.cancel')}
        </Button>
        <Button type="submit" loading={saving}>
          {t('form.save')}
        </Button>
      </div>
    </form>
  );
}
