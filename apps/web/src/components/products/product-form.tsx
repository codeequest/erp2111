'use client';

import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { ProductDetail, ProductLookups, ProductWriteInput } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { marginClass, normaliseDecimal, useErrorText } from './ui';

interface Props {
  /** Omit to create a new product. */
  product?: ProductDetail;
  onSaved: (product: ProductDetail) => void;
  cancelHref: string;
}

interface SupplierOption {
  id: string;
  code?: string;
  name: string;
}

const DECIMAL = /^\d{1,14}(\.\d{1,4})?$/;

type FormKey =
  | 'sku'
  | 'barcode'
  | 'name'
  | 'description'
  | 'categoryId'
  | 'baseUnitId'
  | 'taxRateId'
  | 'salePrice'
  | 'purchasePrice'
  | 'preferredSupplierId'
  | 'minStock';
type FormState = Record<FormKey, string>;

function initialState(p?: ProductDetail): FormState {
  return {
    sku: p?.sku ?? '',
    barcode: p?.barcode ?? '',
    name: p?.name ?? '',
    description: p?.description ?? '',
    categoryId: p?.category?.id ?? '',
    baseUnitId: p?.baseUnit.id ?? '',
    taxRateId: p?.taxRate?.id ?? '',
    salePrice: p?.salePrice ?? '',
    purchasePrice: p?.purchasePrice ?? '0',
    preferredSupplierId: p?.preferredSupplier?.id ?? '',
    minStock: p?.minStock ?? '0',
  };
}

/** Accepts a plain array or a paged result { items } (the suppliers API is not final yet). */
function toSupplierOptions(res: unknown): SupplierOption[] | null {
  const list = Array.isArray(res)
    ? res
    : res && typeof res === 'object' && Array.isArray((res as { items?: unknown }).items)
      ? (res as { items: unknown[] }).items
      : null;
  if (!list) return null;
  return list.filter(
    (s): s is SupplierOption =>
      !!s && typeof s === 'object' && typeof (s as SupplierOption).id === 'string' &&
      typeof (s as SupplierOption).name === 'string',
  );
}

export function ProductForm({ product, onSaved, cancelHref }: Props) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');
  const canReadSuppliers = can('purchasing.supplier.read');

  const [form, setForm] = useState<FormState>(() => initialState(product));
  const [lookups, setLookups] = useState<ProductLookups | null>(null);
  /** null = no supplier list available (endpoint missing or not allowed): the field is hidden. */
  const [suppliers, setSuppliers] = useState<SupplierOption[] | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FormKey, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<ProductLookups>('/inventory/products/lookups')
      .then((l) => {
        setLookups(l);
        // Pre-select the only unit when creating (usually PCS).
        if (!product && l.units.length === 1) {
          setForm((s) => (s.baseUnitId ? s : { ...s, baseUnitId: l.units[0].id }));
        }
      })
      .catch((e) => setServerError(`${t('form.lookupsFailed')} ${errorText(e)}`));
  }, [product, t, errorText]);

  useEffect(() => {
    if (!canReadSuppliers) return;
    api<unknown>('/purchasing/suppliers')
      .then((res) => setSuppliers(toSupplierOptions(res)))
      .catch(() => setSuppliers(null));
  }, [canReadSuppliers]);

  function set(key: FormKey, value: string) {
    setForm((s) => ({ ...s, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function validate(): boolean {
    const e: typeof errors = {};
    if (!form.sku.trim()) e.sku = t('form.errors.sku');
    if (!form.name.trim()) e.name = t('form.errors.name');
    if (!form.baseUnitId) e.baseUnitId = t('form.errors.unit');
    if (!DECIMAL.test(normaliseDecimal(form.salePrice))) e.salePrice = t('form.errors.price');
    if (canSeeCost && !DECIMAL.test(normaliseDecimal(form.purchasePrice)))
      e.purchasePrice = t('form.errors.price');
    if (!DECIMAL.test(normaliseDecimal(form.minStock))) e.minStock = t('form.errors.quantity');
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function onSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    setServerError(null);
    if (!validate()) return;

    // Empty strings clear optional fields (the API turns them into null).
    const body: ProductWriteInput = {
      sku: form.sku.trim(),
      barcode: form.barcode.trim(),
      name: form.name.trim(),
      description: form.description.trim(),
      categoryId: form.categoryId,
      baseUnitId: form.baseUnitId,
      taxRateId: form.taxRateId,
      salePrice: normaliseDecimal(form.salePrice),
      minStock: normaliseDecimal(form.minStock),
    };
    // Only sent when the user may see it / when the list could be loaded.
    if (canSeeCost) body.purchasePrice = normaliseDecimal(form.purchasePrice);
    if (suppliers) body.preferredSupplierId = form.preferredSupplierId || null;

    setSaving(true);
    try {
      const saved = await api<ProductDetail>(
        product ? `/inventory/products/${product.id}` : '/inventory/products',
        { method: product ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      );
      onSaved(saved);
    } catch (e) {
      setServerError(errorText(e));
      setSaving(false);
    }
  }

  // Live margin preview (display only; the server computes the real figures).
  const sale = Number(normaliseDecimal(form.salePrice));
  const purchase = Number(normaliseDecimal(form.purchasePrice));
  const avg = Number(product?.averageCost ?? 0);
  const cost = avg > 0 ? avg : purchase;
  const priceOk = Number.isFinite(sale) && Number.isFinite(cost) && form.salePrice.trim() !== '';
  const profit = priceOk ? sale - cost : null;
  const margin = priceOk && sale > 0 ? ((sale - cost) / sale) * 100 : null;

  const noneHint = (count: number | undefined) => (count === 0 ? t('form.noneYet') : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {serverError && <Alert tone="error">{serverError}</Alert>}

      <Card>
        <CardHeader title={t('form.sections.identification')} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t('fields.sku')} required error={errors.sku} id="sku">
            <Input
              value={form.sku}
              onChange={(e) => set('sku', e.target.value)}
              className="font-mono"
              dir="ltr"
              maxLength={64}
              autoFocus={!product}
            />
          </Field>
          <Field
            label={t('fields.barcode')}
            error={errors.barcode}
            id="barcode"
            hint={t('form.hints.barcode')}
          >
            <Input
              value={form.barcode}
              onChange={(e) => set('barcode', e.target.value)}
              className="font-mono"
              dir="ltr"
              maxLength={64}
            />
          </Field>
          <Field label={t('fields.name')} required error={errors.name} id="name" className="sm:col-span-2">
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={200} />
          </Field>
          <Field label={t('fields.description')} id="description" className="sm:col-span-2">
            <Textarea
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              rows={3}
              maxLength={2000}
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t('form.sections.classification')} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t('fields.category')} id="categoryId" hint={noneHint(lookups?.categories.length)}>
            <Select value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>
              <option value="">{t('form.noCategory')}</option>
              {lookups?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t('fields.baseUnit')}
            required
            error={errors.baseUnitId}
            id="baseUnitId"
            hint={t('form.hints.baseUnit')}
          >
            <Select value={form.baseUnitId} onChange={(e) => set('baseUnitId', e.target.value)}>
              <option value="">{t('form.choose')}</option>
              {lookups?.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code} — {u.name}
                </option>
              ))}
            </Select>
          </Field>
          {suppliers && (
            <Field
              label={t('fields.preferredSupplier')}
              id="preferredSupplierId"
              hint={t('form.hints.supplier')}
              className="sm:col-span-2"
            >
              <Select
                value={form.preferredSupplierId}
                onChange={(e) => set('preferredSupplierId', e.target.value)}
              >
                <option value="">{t('form.noSupplier')}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code ? `${s.code} — ${s.name}` : s.name}
                  </option>
                ))}
                {/* Keep the current supplier selectable even if the list does not contain it. */}
                {product?.preferredSupplier &&
                  !suppliers.some((s) => s.id === product.preferredSupplier!.id) && (
                    <option value={product.preferredSupplier.id}>
                      {product.preferredSupplier.code} — {product.preferredSupplier.name}
                    </option>
                  )}
              </Select>
            </Field>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t('form.sections.pricing')} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t('fields.salePrice')} required error={errors.salePrice} id="salePrice">
            <Input
              numeric
              value={form.salePrice}
              onChange={(e) => set('salePrice', e.target.value)}
              placeholder="0.00"
            />
          </Field>
          {canSeeCost && (
            <Field
              label={t('fields.purchasePrice')}
              error={errors.purchasePrice}
              id="purchasePrice"
              hint={t('form.hints.purchasePrice')}
            >
              <Input
                numeric
                value={form.purchasePrice}
                onChange={(e) => set('purchasePrice', e.target.value)}
                placeholder="0.00"
              />
            </Field>
          )}
          {canSeeCost && (
            <div
              className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:col-span-2"
              aria-live="polite"
            >
              <div>
                <p className="text-xs text-slate-500">
                  {avg > 0 ? t('fields.averageCost') : t('fields.cost')}
                </p>
                <p className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {Number.isFinite(cost) ? f.money(cost) : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t('fields.profit')}</p>
                <p className="mt-0.5 font-medium text-slate-900 tabular-nums">
                  {profit == null ? '—' : f.money(profit)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t('fields.margin')}</p>
                <p
                  className={`mt-0.5 font-semibold tabular-nums ${marginClass(margin == null ? null : String(margin))}`}
                >
                  {margin == null ? '—' : f.percent(margin, true)}
                </p>
              </div>
              <p className="col-span-3 text-xs text-slate-500">{t('form.hints.margin')}</p>
            </div>
          )}
          <Field label={t('fields.taxRate')} id="taxRateId" hint={noneHint(lookups?.taxRates.length)}>
            <Select value={form.taxRateId} onChange={(e) => set('taxRateId', e.target.value)}>
              <option value="">{t('form.companyDefault')}</option>
              {lookups?.taxRates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({f.percent(r.rate, true)})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t('fields.minStock')}
            error={errors.minStock}
            id="minStock"
            hint={t('form.hints.minStock')}
          >
            <Input numeric value={form.minStock} onChange={(e) => set('minStock', e.target.value)} />
          </Field>
        </CardBody>
      </Card>

      <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-xl md:border">
        <Button variant="secondary" href={cancelHref}>
          {tc('actions.cancel')}
        </Button>
        <Button type="submit" icon={Save} loading={saving} disabled={!lookups}>
          {product ? tc('actions.saveChanges') : t('form.create')}
        </Button>
      </div>
    </form>
  );
}
