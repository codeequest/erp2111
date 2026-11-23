'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ImageIcon, Trash2, Upload } from 'lucide-react';
import type { SettingsCompany, SettingsCompanyUpdate, TaxRateRow } from '@erp/shared';
import { api } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { useErrorText } from './shared';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FormState {
  name: string;
  legalName: string;
  address: string;
  phone: string;
  email: string;
  taxId: string;
  currency: string;
  defaultTaxRateId: string;
  allowNegativeStock: boolean;
}

type TextKey = Exclude<keyof FormState, 'allowNegativeStock'>;

function toForm(c: SettingsCompany): FormState {
  return {
    name: c.name,
    legalName: c.legalName ?? '',
    address: c.address ?? '',
    phone: c.phone ?? '',
    email: c.email ?? '',
    taxId: c.taxId ?? '',
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId ?? '',
    allowNegativeStock: c.allowNegativeStock,
  };
}

/** Only the fields that changed, trimmed; "" becomes null for optional fields. */
function changes(initial: FormState, form: FormState): SettingsCompanyUpdate {
  const out: SettingsCompanyUpdate = {};
  const optional = ['legalName', 'address', 'phone', 'email', 'taxId'] as const;
  if (form.name.trim() !== initial.name) out.name = form.name.trim();
  for (const k of optional) {
    const v = form[k].trim();
    if (v !== initial[k]) out[k] = v === '' ? null : v;
  }
  const currency = form.currency.trim().toUpperCase();
  if (currency !== initial.currency) out.currency = currency;
  if (form.defaultTaxRateId !== initial.defaultTaxRateId) {
    out.defaultTaxRateId = form.defaultTaxRateId || null;
  }
  if (form.allowNegativeStock !== initial.allowNegativeStock) {
    out.allowNegativeStock = form.allowNegativeStock;
  }
  return out;
}

export function CompanyTab({
  company,
  taxRates,
  onChange,
}: {
  company: SettingsCompany;
  taxRates: TaxRateRow[];
  onChange: (c: SettingsCompany) => void;
}) {
  const t = useT('settings');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const initial = useMemo(() => toForm(company), [company]);
  const [form, setForm] = useState<FormState>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A save elsewhere (default tax rate, logo) refreshes the untouched fields.
  useEffect(() => setForm(initial), [initial]);

  const errors = {
    name: !form.name.trim() || form.name.trim().length > 200 ? t('company.invalid.name') : null,
    currency: /^[A-Za-z]{3}$/.test(form.currency.trim()) ? null : t('company.invalid.currency'),
    email: form.email.trim() && !EMAIL.test(form.email.trim()) ? t('company.invalid.email') : null,
  };
  const invalid = Object.values(errors).some(Boolean);
  const diff = changes(initial, form);
  const dirty = Object.keys(diff).length > 0;
  const shown = (k: keyof typeof errors) => (submitted ? errors[k] : null);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }
  const text = (key: TextKey) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      set(key, e.target.value),
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError(null);
    if (invalid) return;
    if (!dirty) {
      toast.show({ tone: 'info', title: t('company.noChanges') });
      return;
    }
    setSaving(true);
    try {
      const updated = await api<SettingsCompany>('/settings/company', {
        method: 'PATCH',
        body: JSON.stringify(diff),
      });
      onChange(updated);
      setSubmitted(false);
      toast.success(t('company.saved'));
    } catch (err) {
      setError(errorText(err, t('common:errors.saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  // Inactive rates cannot become the default; keep the current one listed anyway.
  const rateOptions = taxRates.filter((r) => r.isActive || r.id === company.defaultTaxRateId);

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('company.identity')} description={t('company.identityHint')} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label={t('company.name')} required error={shown('name')}>
              <Input {...text('name')} maxLength={200} autoComplete="organization" />
            </Field>
            <Field label={t('company.legalName')}>
              <Input {...text('legalName')} maxLength={200} />
            </Field>
            <Field label={t('company.taxId')} hint={t('company.taxIdHint')}>
              <Input {...text('taxId')} maxLength={50} dir="ltr" className="text-start" />
            </Field>
          </CardBody>
        </Card>

        <LogoCard company={company} onChange={onChange} />

        <Card className="lg:col-span-2">
          <CardHeader title={t('company.contact')} />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label={t('company.address')} className="sm:col-span-2">
              <Textarea {...text('address')} maxLength={500} rows={3} autoComplete="street-address" />
            </Field>
            <Field label={t('company.phone')}>
              <Input {...text('phone')} type="tel" maxLength={50} dir="ltr" autoComplete="tel" />
            </Field>
            <Field label={t('company.email')} error={shown('email')}>
              <Input {...text('email')} type="email" maxLength={200} dir="ltr" autoComplete="email" />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('company.defaults')} description={t('company.defaultsHint')} />
          <CardBody className="grid gap-4">
            <Field label={t('company.currency')} hint={t('company.currencyHint')} required error={shown('currency')}>
              <Input
                {...text('currency')}
                maxLength={3}
                dir="ltr"
                autoCapitalize="characters"
                className="uppercase"
              />
            </Field>
            <Field label={t('company.defaultTaxRate')}>
              <Select
                value={form.defaultTaxRateId}
                onChange={(e) => set('defaultTaxRateId', e.target.value)}
              >
                <option value="">{t('company.noDefaultTaxRate')}</option>
                {rateOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({f.percent(r.rate, true)})
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <Checkbox
                label={t('company.allowNegativeStock')}
                checked={form.allowNegativeStock}
                onChange={(e) => set('allowNegativeStock', e.target.checked)}
                aria-describedby="neg-stock-hint"
              />
              <p id="neg-stock-hint" className="text-xs text-slate-500">
                {t('company.allowNegativeStockHint')}
              </p>
            </div>
          </CardBody>
        </Card>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col-reverse gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-end md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <p className="text-xs text-slate-500 sm:me-auto">
          {t('company.lastUpdated', { date: f.dateTime(company.updatedAt) })}
        </p>
        <Button
          type="button"
          variant="secondary"
          disabled={!dirty || saving}
          onClick={() => {
            setForm(initial);
            setSubmitted(false);
            setError(null);
          }}
        >
          {t('common:actions.reset')}
        </Button>
        <Button type="submit" loading={saving} disabled={!dirty}>
          {t('common:actions.saveChanges')}
        </Button>
      </div>
    </form>
  );
}

function LogoCard({
  company,
  onChange,
}: {
  company: SettingsCompany;
  onChange: (c: SettingsCompany) => void;
}) {
  const t = useT('settings');
  const toast = useToast();
  const errorText = useErrorText();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  /** Local preview while the upload runs. */
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => () => {
    if (pending) URL.revokeObjectURL(pending);
  }, [pending]);

  async function upload(file: File) {
    setError(null);
    if (!LOGO_TYPES.includes(file.type)) return setError(t('company.logo.badType'));
    if (file.size > MAX_LOGO_BYTES) return setError(t('company.logo.tooLarge'));
    setPending(URL.createObjectURL(file));
    setBusy('upload');
    try {
      const body = new FormData();
      body.append('file', file);
      const updated = await api<SettingsCompany>('/settings/company/logo', { method: 'POST', body });
      onChange(updated);
      toast.success(t('company.logo.uploaded'));
    } catch (err) {
      setError(errorText(err, t('common:errors.saveFailed')));
    } finally {
      setBusy(null);
      setPending(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function remove() {
    setBusy('remove');
    setError(null);
    try {
      const updated = await api<SettingsCompany>('/settings/company/logo', { method: 'DELETE' });
      onChange(updated);
      setConfirmRemove(false);
      toast.success(t('company.logo.removed'));
    } catch (err) {
      setConfirmRemove(false);
      setError(errorText(err, t('common:errors.saveFailed')));
    } finally {
      setBusy(null);
    }
  }

  const src = pending ?? company.logoUrl;

  return (
    <Card>
      <CardHeader title={t('company.logo.title')} description={t('company.logo.hint')} />
      <CardBody className="space-y-4">
        <div
          className="grid h-36 place-items-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50"
          aria-busy={busy === 'upload' || undefined}
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- served by the API, any size
            <img
              src={src}
              alt={t('company.logo.alt')}
              className={busy === 'upload' ? 'max-h-32 max-w-full object-contain opacity-60' : 'max-h-32 max-w-full object-contain'}
            />
          ) : (
            <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
              <ImageIcon aria-hidden className="size-8 text-slate-400" />
              {t('company.logo.none')}
            </div>
          )}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            icon={Upload}
            loading={busy === 'upload'}
            disabled={busy !== null}
            onClick={() => inputRef.current?.click()}
          >
            {company.logoUrl ? t('company.logo.replace') : t('company.logo.upload')}
          </Button>
          {company.logoUrl && (
            <Button
              type="button"
              variant="ghost"
              icon={Trash2}
              disabled={busy !== null}
              onClick={() => setConfirmRemove(true)}
            >
              {t('company.logo.remove')}
            </Button>
          )}
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
        loading={busy === 'remove'}
        danger
        title={t('company.logo.removeTitle')}
        message={t('company.logo.removeBody')}
        confirmLabel={t('company.logo.remove')}
      />
    </Card>
  );
}
