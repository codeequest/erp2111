'use client';

import { useEffect, useState } from 'react';
import type { SupplierDetail, SupplierInput } from '@erp/shared';
import { Alert, Button, Field, Input, Modal, Textarea, useToast } from '@/components/ui';
import { useT } from '@/i18n';
import { api, ApiRequestError } from '@/lib/api';
import { usePurchasingError } from './ui';

interface Form {
  code: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  paymentTermDays: string;
  notes: string;
}

const EMPTY: Form = {
  code: '',
  name: '',
  email: '',
  phone: '',
  address: '',
  taxId: '',
  paymentTermDays: '0',
  notes: '',
};

/** Create (supplier = null) or edit a supplier. Calls onSaved with the API result. */
export function SupplierFormModal({
  open,
  onClose,
  supplier,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  supplier: SupplierDetail | null;
  onSaved: (s: SupplierDetail) => void;
}) {
  const t = useT('purchasing');
  const tc = useT('common');
  const toast = useToast();
  const errorText = usePurchasingError();
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setApiError(null);
    setForm(
      supplier
        ? {
            code: supplier.code,
            name: supplier.name,
            email: supplier.email ?? '',
            phone: supplier.phone ?? '',
            address: supplier.address ?? '',
            taxId: supplier.taxId ?? '',
            paymentTermDays: String(supplier.paymentTermDays),
            notes: supplier.notes ?? '',
          }
        : EMPTY,
    );
  }, [open, supplier]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  function validate(): boolean {
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = tc('form.required');
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = tc('form.invalidEmail');
    }
    const days = Number(form.paymentTermDays);
    if (!Number.isInteger(days) || days < 0 || days > 365) next.paymentTermDays = tc('form.invalidNumber');
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    setApiError(null);
    const body: SupplierInput = {
      code: form.code.trim() || null,
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      taxId: form.taxId.trim() || null,
      paymentTermDays: Number(form.paymentTermDays),
      notes: form.notes.trim() || null,
    };
    try {
      const saved = await api<SupplierDetail>(
        supplier ? `/purchasing/suppliers/${supplier.id}` : '/purchasing/suppliers',
        { method: supplier ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      );
      toast.success(supplier ? t('suppliers.saved') : t('suppliers.created'));
      onSaved(saved);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setErrors((x) => ({ ...x, code: t('suppliers.duplicateCode') }));
      } else {
        setApiError(errorText(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      loading={saving}
      title={supplier ? t('suppliers.edit') : t('suppliers.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="supplier-form" loading={saving}>
            {tc('actions.save')}
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {apiError && (
          <div className="sm:col-span-2">
            <Alert tone="error">{apiError}</Alert>
          </div>
        )}
        <Field label={t('suppliers.fields.code')} hint={supplier ? undefined : t('suppliers.fields.codeHint')} error={errors.code}>
          <Input dir="ltr" value={form.code} onChange={set('code')} maxLength={32} invalid={!!errors.code} />
        </Field>
        <Field label={t('suppliers.fields.name')} required error={errors.name}>
          <Input value={form.name} onChange={set('name')} maxLength={200} invalid={!!errors.name} autoFocus />
        </Field>
        <Field label={t('suppliers.fields.email')} error={errors.email}>
          <Input dir="ltr" type="email" value={form.email} onChange={set('email')} invalid={!!errors.email} />
        </Field>
        <Field label={t('suppliers.fields.phone')}>
          <Input dir="ltr" type="tel" value={form.phone} onChange={set('phone')} maxLength={50} />
        </Field>
        <Field label={t('suppliers.fields.taxId')}>
          <Input dir="ltr" value={form.taxId} onChange={set('taxId')} maxLength={50} />
        </Field>
        <Field label={t('suppliers.fields.paymentTermDays')} error={errors.paymentTermDays}>
          <Input
            numeric
            inputMode="numeric"
            value={form.paymentTermDays}
            onChange={set('paymentTermDays')}
            invalid={!!errors.paymentTermDays}
          />
        </Field>
        <Field label={t('suppliers.fields.address')} className="sm:col-span-2">
          <Textarea value={form.address} onChange={set('address')} maxLength={500} />
        </Field>
        <Field label={t('suppliers.fields.notes')} className="sm:col-span-2">
          <Textarea value={form.notes} onChange={set('notes')} maxLength={2000} />
        </Field>
      </form>
    </Modal>
  );
}
