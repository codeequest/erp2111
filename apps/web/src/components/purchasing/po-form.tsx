'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import type {
  PoDetail,
  PoInput,
  PoLookups,
  PoProductOption,
  PoProductUnitOption,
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
import { ProductPicker } from './product-picker';
import { normaliseDecimal, round2, todayIso, usePurchasingError } from './ui';

interface LineState {
  key: string;
  product: { id: string; sku: string; name: string };
  units: PoProductUnitOption[];
  taxRate: string;
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
}

const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;
let keySeq = 0;
const nextKey = () => `l${++keySeq}`;

/** Create (initial undefined) or edit a draft purchase order. */
export function PoForm({ initial }: { initial?: PoDetail }) {
  const t = useT('purchasing');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();
  const errorText = usePurchasingError();

  const [lookups, setLookups] = useState<PoLookups | null>(null);
  const [supplierId, setSupplierId] = useState(initial?.supplier.id ?? '');
  const [warehouseId, setWarehouseId] = useState(initial?.warehouse.id ?? '');
  const [orderDate, setOrderDate] = useState(initial?.orderDate ?? todayIso());
  const [expectedDate, setExpectedDate] = useState(initial?.expectedDate ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [lines, setLines] = useState<LineState[]>([]);
  const [ready, setReady] = useState(!initial);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    api<PoLookups>('/purchasing/orders/lookups')
      .then((l) => {
        setLookups(l);
        setWarehouseId((w) => w || (l.warehouses.find((x) => x.isDefault) ?? l.warehouses[0])?.id || '');
        if (!initial) {
          const s = new URLSearchParams(window.location.search).get('supplierId');
          if (s && l.suppliers.some((x) => x.id === s)) setSupplierId(s);
        }
      })
      .catch((e) => setApiError(errorText(e)));
  }, [initial, errorText]);

  // Editing: rebuild the lines with the unit choices of each product.
  useEffect(() => {
    if (!initial) return;
    let cancelled = false;
    (async () => {
      const options = new Map<string, PoProductOption>();
      await Promise.all(
        [...new Set(initial.lines.map((l) => l.product.sku))].map((sku) =>
          api<PoProductOption[]>(`/purchasing/orders/products?search=${encodeURIComponent(sku)}`)
            .then((r) => r.forEach((p) => options.set(p.id, p)))
            .catch(() => undefined),
        ),
      );
      if (cancelled) return;
      setLines(
        initial.lines.map((l) => {
          const opt = options.get(l.product.id);
          const units = opt?.units ?? [
            { ...l.unit, factor: l.unitFactor, unitPrice: l.unitPrice, isBase: l.unitFactor === '1' },
          ];
          return {
            key: nextKey(),
            product: l.product,
            units: units.some((u) => u.id === l.unit.id)
              ? units
              : [...units, { ...l.unit, factor: l.unitFactor, unitPrice: l.unitPrice, isBase: false }],
            taxRate: l.taxRate,
            unitId: l.unit.id,
            quantity: trimZeros(l.quantity),
            unitPrice: trimZeros(l.unitPrice),
            discountPct: trimZeros(l.discountPct),
          };
        }),
      );
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [initial]);

  function addProduct(p: PoProductOption) {
    const base = p.units[0];
    setLines((ls) => [
      ...ls,
      {
        key: nextKey(),
        product: { id: p.id, sku: p.sku, name: p.name },
        units: p.units,
        taxRate: p.taxRate,
        unitId: base.id,
        quantity: '1',
        unitPrice: trimZeros(base.unitPrice),
        discountPct: '0',
      },
    ]);
  }

  function update(key: string, patch: Partial<LineState>) {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function changeUnit(line: LineState, unitId: string) {
    const unit = line.units.find((u) => u.id === unitId);
    update(line.key, { unitId, ...(unit ? { unitPrice: trimZeros(unit.unitPrice) } : {}) });
  }

  // On-screen estimate, same rules as the server (line discount, tax rounded per line).
  const estimate = useMemo(() => {
    let subtotal = 0;
    let gross = 0;
    let tax = 0;
    const perLine = lines.map((l) => {
      const q = Number(normaliseDecimal(l.quantity)) || 0;
      const p = Number(normaliseDecimal(l.unitPrice)) || 0;
      const d = Number(normaliseDecimal(l.discountPct)) || 0;
      const sub = round2((q * p * (100 - d)) / 100);
      const lineTax = round2((sub * Number(l.taxRate)) / 100);
      gross += q * p;
      subtotal += sub;
      tax += lineTax;
      return sub;
    });
    return {
      perLine,
      subtotal: round2(subtotal),
      discount: round2(round2(gross) - subtotal),
      tax: round2(tax),
      total: round2(subtotal + tax),
    };
  }, [lines]);

  function lineErrors(l: LineState) {
    const q = normaliseDecimal(l.quantity);
    const p = normaliseDecimal(l.unitPrice);
    const d = normaliseDecimal(l.discountPct || '0');
    return {
      quantity: !DECIMAL.test(q) || Number(q) <= 0 ? tc('form.positive') : undefined,
      unitPrice: !DECIMAL.test(p) ? tc('form.invalidNumber') : undefined,
      discountPct: !DECIMAL.test(d) || Number(d) > 100 ? tc('form.invalidNumber') : undefined,
    };
  }

  const headerErrors = {
    supplierId: !supplierId ? tc('form.required') : undefined,
    orderDate: !orderDate ? tc('form.required') : undefined,
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setApiError(null);
    const invalid =
      Object.values(headerErrors).some(Boolean) ||
      lines.length === 0 ||
      lines.some((l) => Object.values(lineErrors(l)).some(Boolean));
    if (invalid) return;
    const body: PoInput = {
      supplierId,
      warehouseId: warehouseId || undefined,
      orderDate,
      expectedDate: expectedDate || null,
      notes: notes.trim() || null,
      lines: lines.map((l) => ({
        productId: l.product.id,
        unitId: l.unitId,
        quantity: normaliseDecimal(l.quantity),
        unitPrice: normaliseDecimal(l.unitPrice),
        discountPct: normaliseDecimal(l.discountPct || '0'),
      })),
    };
    setSaving(true);
    try {
      const po = await api<PoDetail>(initial ? `/purchasing/orders/${initial.id}` : '/purchasing/orders', {
        method: initial ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      toast.success(initial ? t('orders.saved') : t('orders.created'));
      router.push(`/purchasing/orders/${po.id}`);
    } catch (err) {
      setApiError(errorText(err, t('orders.conflict')));
      setSaving(false);
    }
  }

  const title = initial ? t('orders.editTitle', { number: initial.number }) : t('orders.newTitle');
  const cancelHref = initial ? `/purchasing/orders/${initial.id}` : '/purchasing/orders';

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[
          { label: t('orders.title'), href: '/purchasing/orders' },
          ...(initial ? [{ label: initial.number, href: cancelHref, ltr: true }] : []),
          { label: initial ? tc('actions.edit') : t('orders.new') },
        ]}
        title={title}
      />

      {apiError && <Alert tone="error">{apiError}</Alert>}
      {lookups && lookups.warehouses.length === 0 && <Alert tone="warning">{t('orders.noWarehouse')}</Alert>}

      <form onSubmit={submit} noValidate>
        <Card>
          <CardHeader title={t('orders.sections.header')} />
          <CardBody>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field
                label={t('orders.fields.supplier')}
                required
                error={submitted ? headerErrors.supplierId : undefined}
                className="lg:col-span-2"
              >
                <Select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  invalid={submitted && !!headerErrors.supplierId}
                >
                  <option value="">{t('orders.chooseSupplier')}</option>
                  {initial && !lookups?.suppliers.some((s) => s.id === initial.supplier.id) && (
                    <option value={initial.supplier.id}>{initial.supplier.name}</option>
                  )}
                  {lookups?.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('orders.fields.warehouse')} className="lg:col-span-2">
                <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  {lookups?.warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t('orders.fields.orderDate')}
                required
                error={submitted ? headerErrors.orderDate : undefined}
              >
                <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
              </Field>
              <Field label={t('orders.fields.expectedDate')}>
                <Input
                  type="date"
                  value={expectedDate}
                  min={orderDate || undefined}
                  onChange={(e) => setExpectedDate(e.target.value)}
                />
              </Field>
              <Field label={t('orders.fields.notes')} className="sm:col-span-2">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className="min-h-11" />
              </Field>
            </div>
          </CardBody>
        </Card>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-3">
            <CardHeader title={t('orders.sections.lines')} />
            <CardBody className="space-y-4">
              <ProductPicker onPick={addProduct} />
              {submitted && lines.length === 0 && <Alert tone="error">{t('orders.lines.empty')}</Alert>}
              {!ready ? (
                <Spinner label={tc('labels.loading')} />
              ) : (
                lines.length > 0 && (
                  <div className="-mx-4 overflow-x-auto md:-mx-5">
                    <table className="w-full min-w-[46rem] text-sm">
                      <caption className="sr-only">{t('orders.sections.lines')}</caption>
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                          <th scope="col" className="h-10 px-4 text-start">{t('orders.lines.product')}</th>
                          <th scope="col" className="h-10 px-2 text-start">{t('orders.lines.unit')}</th>
                          <th scope="col" className="h-10 px-2 text-end">{t('orders.lines.qty')}</th>
                          <th scope="col" className="h-10 px-2 text-end">{t('orders.lines.unitPrice')}</th>
                          <th scope="col" className="h-10 px-2 text-end">{t('orders.lines.discount')}</th>
                          <th scope="col" className="h-10 px-2 text-end">{t('orders.lines.tax')}</th>
                          <th scope="col" className="h-10 px-2 text-end">{t('orders.lines.amount')}</th>
                          <th scope="col" className="h-10 px-2">
                            <span className="sr-only">{tc('labels.actions')}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l, i) => {
                          const err: Partial<ReturnType<typeof lineErrors>> = submitted ? lineErrors(l) : {};
                          return (
                            <tr key={l.key} className="border-t border-slate-100 align-top">
                              <td className="px-4 py-2">
                                <div className="font-medium text-slate-900">{l.product.name}</div>
                                <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
                                  {l.product.sku}
                                </div>
                              </td>
                              <td className="px-2 py-2">
                                <Select
                                  aria-label={`${t('orders.lines.unit')} ${i + 1}`}
                                  value={l.unitId}
                                  onChange={(e) => changeUnit(l, e.target.value)}
                                  className="w-36"
                                >
                                  {l.units.map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.isBase ? u.code : t('orders.lines.packOf', { unit: u.code, factor: f.qty(u.factor) })}
                                    </option>
                                  ))}
                                </Select>
                              </td>
                              <td className="px-2 py-2">
                                <Input
                                  numeric
                                  aria-label={`${t('orders.lines.qty')} ${i + 1}`}
                                  value={l.quantity}
                                  onChange={(e) => update(l.key, { quantity: e.target.value })}
                                  invalid={!!err.quantity}
                                  title={err.quantity}
                                  className="w-24"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <Input
                                  numeric
                                  aria-label={`${t('orders.lines.unitPrice')} ${i + 1}`}
                                  value={l.unitPrice}
                                  onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                                  invalid={!!err.unitPrice}
                                  title={err.unitPrice}
                                  className="w-28"
                                />
                              </td>
                              <td className="px-2 py-2">
                                <Input
                                  numeric
                                  aria-label={`${t('orders.lines.discount')} ${i + 1}`}
                                  value={l.discountPct}
                                  onChange={(e) => update(l.key, { discountPct: e.target.value })}
                                  invalid={!!err.discountPct}
                                  title={err.discountPct}
                                  className="w-20"
                                />
                              </td>
                              <td className="h-12 px-2 py-2 text-end text-slate-600 tabular-nums">
                                {f.number(l.taxRate)}
                              </td>
                              <td className="h-12 px-2 py-2 text-end font-medium text-slate-900 tabular-nums">
                                {f.money(estimate.perLine[i])}
                              </td>
                              <td className="px-2 py-2">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  icon={Trash2}
                                  aria-label={t('orders.lines.remove', { n: i + 1 })}
                                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </CardBody>
          </Card>

          <Card className="self-start lg:col-start-3">
            <CardHeader title={t('orders.sections.totals')} />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <TotalRow label={t('orders.totals.subtotal')} value={f.money(estimate.subtotal)} />
                {estimate.discount > 0 && (
                  <TotalRow label={t('orders.totals.discount')} value={f.money(estimate.discount)} />
                )}
                <TotalRow label={t('orders.totals.tax')} value={f.money(estimate.tax)} />
                <TotalRow label={t('orders.totals.total')} value={f.money(estimate.total)} strong />
              </dl>
              <p className="mt-3 text-xs text-slate-500">{t('orders.totals.estimate')}</p>
            </CardBody>
          </Card>
        </div>

        <div className="sticky bottom-0 z-10 mt-6 flex justify-end gap-2 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
          <Button variant="secondary" href={cancelHref} disabled={saving}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" loading={saving} disabled={!lookups || !ready}>
            {t('orders.actions.saveDraft')}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={
        strong
          ? 'flex justify-between gap-4 border-t border-slate-200 pt-2 text-lg font-semibold text-slate-900'
          : 'flex justify-between gap-4 text-slate-700'
      }
    >
      <dt>{label}</dt>
      <dd className="text-end tabular-nums">{value}</dd>
    </div>
  );
}

/** "12.5000" -> "12.5" for the inputs. */
function trimZeros(v: string): string {
  return v.includes('.') ? v.replace(/\.?0+$/, '') : v;
}
