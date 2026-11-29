'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Building2, FileText, ImagePlus, Loader2, Trash2, Upload } from 'lucide-react';
import {
  LOGO_MAX_BYTES,
  type CompanySettingsDto,
  type CompanySettingsInput,
  type TaxRateSettingRow,
} from '@erp/shared';
import { api, apiOpen } from '@/lib/api';
import {
  ErrorBanner,
  Field,
  SaveButton,
  adminBtnSecondary,
  adminInput,
  card,
} from '@/components/admin/ui';

type Form = {
  name: string;
  legalName: string;
  taxId: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  defaultTaxRateId: string;
};

const COMMON_CURRENCIES = ['TND', 'EUR', 'USD', 'GBP', 'MAD', 'DZD', 'LYD', 'SAR', 'AED', 'CHF'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toForm(c: CompanySettingsDto): Form {
  return {
    name: c.name,
    legalName: c.legalName ?? '',
    taxId: c.taxId ?? '',
    address: c.address ?? '',
    phone: c.phone ?? '',
    email: c.email ?? '',
    currency: c.currency,
    defaultTaxRateId: c.defaultTaxRateId ?? '',
  };
}

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!f.name.trim()) e.name = 'The company name is required';
  if (f.email.trim() && !EMAIL.test(f.email.trim())) e.email = 'Enter a valid e-mail address';
  if (!/^[A-Za-z]{3}$/.test(f.currency)) e.currency = 'Choose a currency';
  return e;
}

function currencyName(code: string) {
  try {
    return new Intl.DisplayNames(undefined, { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function CompanySettings() {
  const [company, setCompany] = useState<CompanySettingsDto | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [rates, setRates] = useState<TaxRateSettingRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    Promise.all([
      api<CompanySettingsDto>('/settings/company'),
      api<TaxRateSettingRow[]>('/settings/tax-rates'),
    ])
      .then(([c, r]) => {
        setCompany(c);
        setForm(toForm(c));
        setRates(r);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const allCurrencies = useMemo(() => {
    const supported =
      typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : [];
    return supported.filter((c) => !COMMON_CURRENCIES.includes(c));
  }, []);

  if (!form || !company) {
    return error ? (
      <ErrorBanner message={error} />
    ) : (
      <Loader2 className="mx-auto my-16 size-6 animate-spin text-slate-400" />
    );
  }

  const initial = toForm(company);
  const dirty = (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== initial[k]);
  const errors = touched ? validate(form) : {};
  const set =
    (k: keyof Form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm({ ...form, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!form || Object.keys(validate(form)).length) return;
    setBusy(true);
    setError(null);
    const body: CompanySettingsInput = {
      name: form.name,
      legalName: form.legalName || null,
      taxId: form.taxId || null,
      address: form.address || null,
      phone: form.phone || null,
      email: form.email || null,
      currency: form.currency,
      defaultTaxRateId: form.defaultTaxRateId || null,
    };
    try {
      const saved = await api<CompanySettingsDto>('/settings/company', {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setCompany(saved);
      setForm(toForm(saved));
      setTouched(false);
      setSavedAt(Date.now());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const activeRates = rates.filter((r) => r.isActive || r.id === company.defaultTaxRateId);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form onSubmit={save} className={clsx(card, 'animate-fade-up')} noValidate>
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Company details</h2>
          <p className="text-sm text-slate-500">Printed on every document and PDF</p>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Company name *" error={errors.name}>
            <input
              value={form.name}
              onChange={set('name')}
              className={adminInput}
              maxLength={150}
            />
          </Field>
          <Field label="Legal name" hint="If different, e.g. with SARL / SA">
            <input
              value={form.legalName}
              onChange={set('legalName')}
              className={adminInput}
              maxLength={200}
            />
          </Field>
          <Field label="Tax ID" hint="Matricule fiscal / VAT number">
            <input
              value={form.taxId}
              onChange={set('taxId')}
              className={clsx(adminInput, 'font-mono')}
              maxLength={50}
            />
          </Field>
          <Field
            label="Currency *"
            error={errors.currency}
            hint="Changing it does not convert existing amounts"
          >
            <select value={form.currency} onChange={set('currency')} className={adminInput}>
              {!COMMON_CURRENCIES.includes(form.currency) &&
                !allCurrencies.includes(form.currency) && (
                  <option value={form.currency}>{form.currency}</option>
                )}
              <optgroup label="Common">
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c} — {currencyName(c)}
                  </option>
                ))}
              </optgroup>
              {allCurrencies.length > 0 && (
                <optgroup label="All currencies">
                  {allCurrencies.map((c) => (
                    <option key={c} value={c}>
                      {c} — {currencyName(c)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <textarea
              value={form.address}
              onChange={set('address')}
              rows={3}
              className={clsx(adminInput, 'resize-y')}
              maxLength={500}
              placeholder={'Street\nPostcode City\nCountry'}
            />
          </Field>
          <Field label="Phone">
            <input
              value={form.phone}
              onChange={set('phone')}
              className={adminInput}
              maxLength={50}
              type="tel"
            />
          </Field>
          <Field label="E-mail" error={errors.email}>
            <input
              value={form.email}
              onChange={set('email')}
              className={adminInput}
              maxLength={200}
              type="email"
            />
          </Field>
          <Field
            label="Default tax rate"
            hint="Pre-selected on new products and document lines"
            className="sm:col-span-2"
          >
            <select
              value={form.defaultTaxRateId}
              onChange={set('defaultTaxRateId')}
              className={adminInput}
            >
              <option value="">No default</option>
              {activeRates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({Number(r.rate)}%)
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <span className="text-xs text-slate-500">
            {dirty ? 'You have unsaved changes' : 'All changes saved'}
          </span>
          <SaveButton busy={busy} savedAt={savedAt} disabled={!dirty} />
        </div>
        {error && (
          <div className="px-5 pb-4">
            <ErrorBanner message={error} />
          </div>
        )}
      </form>

      <div className="space-y-6">
        <LogoCard company={company} onChange={setCompany} />
        <HeaderPreview company={company} form={form} />
      </div>
    </div>
  );
}

function LogoCard({
  company,
  onChange,
}: {
  company: CompanySettingsDto;
  onChange: (c: CompanySettingsDto) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  async function upload(file: File) {
    setError(null);
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Choose a PNG or JPEG image');
      return;
    }
    if (file.size > LOGO_MAX_BYTES) {
      setError('The logo must be 1 MB or smaller');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      onChange(
        await api<CompanySettingsDto>('/settings/company/logo', { method: 'POST', body: fd }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      onChange(await api<CompanySettingsDto>('/settings/company/logo', { method: 'DELETE' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={clsx(card, 'animate-fade-up p-5 [animation-delay:60ms]')}>
      <h2 className="font-semibold text-slate-900">Logo</h2>
      <p className="text-sm text-slate-500">PNG or JPEG, up to 1 MB</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f) void upload(f);
        }}
        className={clsx(
          'relative mt-4 grid h-36 place-items-center overflow-hidden rounded-lg border-2 border-dashed transition',
          drag
            ? 'border-mod-admin bg-slate-100'
            : 'border-slate-200 bg-[repeating-conic-gradient(#f8fafc_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]',
        )}
      >
        {company.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={company.logoUrl}
            src={company.logoUrl}
            alt="Company logo"
            className="animate-pop max-h-28 max-w-[85%] object-contain"
          />
        ) : (
          <div className="flex flex-col items-center text-slate-400">
            <ImagePlus className="size-8" />
            <span className="mt-1 text-xs">Drop an image here</span>
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-white/70 backdrop-blur-sm">
            <Loader2 className="size-6 animate-spin text-slate-500" />
          </div>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          className={clsx(adminBtnSecondary, 'flex-1')}
        >
          <Upload className="size-4" /> {company.logoUrl ? 'Replace' : 'Upload'}
        </button>
        {company.logoUrl && (
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className={clsx(adminBtnSecondary, 'text-red-600 hover:bg-red-50')}
            aria-label="Remove logo"
          >
            <Trash2 className="size-4" />
          </button>
        )}
      </div>
      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} />
        </div>
      )}
    </div>
  );
}

/** Live mock of the PDF header, updated as the form is typed in. */
function HeaderPreview({ company, form }: { company: CompanySettingsDto; form: Form }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openPdf() {
    setBusy(true);
    setError(null);
    try {
      await apiOpen('/settings/pdf-preview');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const contact = [form.phone, form.email].filter(Boolean).join(' · ');
  const legal = [form.legalName || form.name, form.taxId && `Tax ID: ${form.taxId}`]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={clsx(card, 'animate-fade-up p-5 [animation-delay:120ms]')}>
      <h2 className="font-semibold text-slate-900">Document preview</h2>
      <p className="text-sm text-slate-500">Header and footer of every PDF</p>
      <div className="mt-4 aspect-[1/1.2] rounded-md bg-white p-3 text-[7px] leading-tight shadow-md ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-lg">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex min-w-0 gap-1.5">
            {company.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logoUrl} alt="" className="size-6 shrink-0 object-contain" />
            ) : (
              <Building2 className="size-6 shrink-0 text-slate-300" />
            )}
            <div className="min-w-0">
              <p className="truncate text-[9px] font-bold text-slate-900">
                {form.name || 'Company name'}
              </p>
              <p className="whitespace-pre-line text-slate-500">{form.address}</p>
              {contact && <p className="truncate text-slate-500">{contact}</p>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] font-bold text-slate-900">INVOICE</p>
            <p className="text-slate-600">INV-2026-00042</p>
          </div>
        </div>
        <div className="mt-2 space-y-1">
          {[90, 75, 82, 60, 70].map((w, i) => (
            <div key={i} className="h-1.5 rounded bg-slate-100" style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="mt-[45%] flex justify-between gap-2 border-t border-slate-200 pt-1 text-slate-400">
          <span className="truncate">{legal}</span>
          <span className="shrink-0">Page 1 of 1</span>
        </div>
      </div>
      <button
        type="button"
        onClick={openPdf}
        disabled={busy}
        className={clsx(adminBtnSecondary, 'mt-3 w-full')}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}
        Open sample PDF
      </button>
      <p className="mt-2 text-xs text-slate-400">The sample uses the saved details.</p>
      {error && (
        <div className="mt-3">
          <ErrorBanner message={error} />
        </div>
      )}
    </div>
  );
}
