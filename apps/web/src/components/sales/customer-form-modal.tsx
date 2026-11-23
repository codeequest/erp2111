'use client';

import { useEffect, useState } from 'react';
import type { CustomerDetail, CustomerInput } from '@erp/shared';
import { Alert, Button, Field, Input, Modal, Textarea } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { normaliseDecimal, useSalesError } from './shared';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Edit this customer; create a new one when absent */
  customer?: CustomerDetail | null;
  onSaved: (c: CustomerDetail) => void;
}

const EMPTY = {
  code: '',
  name: '',
  email: '',
  phone: '',
  address: '',
  taxId: '',
  paymentTermDays: '0',
  creditLimit: '',
  notes: '',
};

export function CustomerFormModal({ open, onClose, customer, onSaved }: Props) {
  const t = useT('sales');
  const tc = useT('common');
  const errorText = useSalesError();
  const [v, setV] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof EMPTY, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setError(null);
    setV(
      customer
        ? {
            code: customer.code,
            name: customer.name,
            email: customer.email ?? '',
            phone: customer.phone ?? '',
            address: customer.address ?? '',
            taxId: customer.taxId ?? '',
            paymentTermDays: String(customer.paymentTermDays),
            creditLimit: customer.creditLimit ?? '',
            notes: customer.notes ?? '',
          }
        : EMPTY,
    );
  }, [open, customer]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!v.code.trim()) errs.code = tc('form.required');
    if (!v.name.trim()) errs.name = tc('form.required');
    if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) errs.email = tc('form.invalidEmail');
    if (!/^\d{1,4}$/.test(v.paymentTermDays.trim())) errs.paymentTermDays = tc('form.invalidNumber');
    const limit = normaliseDecimal(v.creditLimit);
    if (limit && !/^\d{1,16}(\.\d{1,2})?$/.test(limit)) errs.creditLimit = tc('form.invalidNumber');
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const body: CustomerInput = {
      code: v.code.trim(),
      name: v.name.trim(),
      email: v.email.trim() || null,
      phone: v.phone.trim() || null,
      address: v.address.trim() || null,
      taxId: v.taxId.trim() || null,
      paymentTermDays: Number(v.paymentTermDays),
      creditLimit: limit || null,
      notes: v.notes.trim() || null,
    };
    setSaving(true);
    setError(null);
    try {
      const saved = await api<CustomerDetail>(customer ? `/sales/customers/${customer.id}` : '/sales/customers', {
        method: customer ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err, t('customers.duplicateCode')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      loading={saving}
      size="2xl"
      title={customer ? t('customers.edit') : t('customers.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="customer-form" loading={saving}>
            {tc('actions.save')}
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('customers.fields.code')} required error={errors.code}>
            <Input dir="ltr" value={v.code} onChange={set('code')} maxLength={32} autoComplete="off" />
          </Field>
          <Field label={t('customers.fields.name')} required error={errors.name}>
            <Input value={v.name} onChange={set('name')} maxLength={200} />
          </Field>
          <Field label={t('customers.fields.email')} error={errors.email}>
            <Input dir="ltr" type="email" value={v.email} onChange={set('email')} maxLength={200} />
          </Field>
          <Field label={t('customers.fields.phone')}>
            <Input dir="ltr" type="tel" value={v.phone} onChange={set('phone')} maxLength={50} />
          </Field>
          <Field label={t('customers.fields.taxId')}>
            <Input dir="ltr" value={v.taxId} onChange={set('taxId')} maxLength={64} />
          </Field>
          <Field label={t('customers.fields.paymentTermDays')} error={errors.paymentTermDays}>
            <Input numeric value={v.paymentTermDays} onChange={set('paymentTermDays')} />
          </Field>
          <Field
            label={t('customers.fields.creditLimit')}
            hint={t('customers.fields.creditLimitHint')}
            error={errors.creditLimit}
          >
            <Input numeric value={v.creditLimit} onChange={set('creditLimit')} />
          </Field>
          <Field label={t('customers.fields.address')} className="sm:col-span-2">
            <Textarea value={v.address} onChange={set('address')} maxLength={1000} rows={2} />
          </Field>
          <Field label={t('customers.fields.notes')} className="sm:col-span-2">
            <Textarea value={v.notes} onChange={set('notes')} maxLength={2000} rows={2} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
