'use client';

import { useState } from 'react';
import clsx from 'clsx';
import { UserRound } from 'lucide-react';
import type { CustomerDetail, CustomerInput } from '@erp/shared';
import { api } from '@/lib/api';
import { ErrorBanner, Field, SaveButton } from '@/components/admin/ui';
import { Modal, salesBtnPrimary, salesBtnSecondary, salesInput } from '@/components/sales/ui';

type Form = {
  code: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  paymentTermDays: string;
  creditLimit: string;
  notes: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AMOUNT = /^\d{1,14}(\.\d{1,2})?$/;

function toForm(c?: CustomerDetail | null): Form {
  return {
    code: c?.code ?? '',
    name: c?.name ?? '',
    email: c?.email ?? '',
    phone: c?.phone ?? '',
    address: c?.address ?? '',
    taxId: c?.taxId ?? '',
    paymentTermDays: String(c?.paymentTermDays ?? 0),
    creditLimit: c?.creditLimit ? String(Number(c.creditLimit)) : '',
    notes: c?.notes ?? '',
  };
}

function validate(f: Form) {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!f.name.trim()) e.name = 'The name is required';
  if (f.code.trim() && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/.test(f.code.trim()))
    e.code = 'Letters, digits, dots, dashes or underscores';
  if (f.email.trim() && !EMAIL.test(f.email.trim())) e.email = 'Enter a valid e-mail address';
  const days = Number(f.paymentTermDays);
  if (!Number.isInteger(days) || days < 0 || days > 365) e.paymentTermDays = '0 to 365 days';
  if (f.creditLimit.trim() && !AMOUNT.test(f.creditLimit.trim()))
    e.creditLimit = 'An amount ≥ 0 with at most 2 decimals';
  return e;
}

/** Create (customer = null) or edit a customer in a dialog. */
export function CustomerFormModal({
  open,
  customer,
  onClose,
  onSaved,
}: {
  open: boolean;
  customer: CustomerDetail | null;
  onClose: () => void;
  onSaved: (c: CustomerDetail) => void;
}) {
  const [form, setForm] = useState<Form>(() => toForm(customer));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOpen, setLastOpen] = useState(open);

  // Reset the form each time the dialog opens.
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setForm(toForm(customer));
      setTouched(false);
      setError(null);
    }
  }

  const errors = touched ? validate(form) : {};
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    setTouched(true);
    if (Object.keys(validate(form)).length) return;
    setBusy(true);
    setError(null);
    const body: CustomerInput = {
      name: form.name.trim(),
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      taxId: form.taxId.trim() || null,
      paymentTermDays: Number(form.paymentTermDays),
      creditLimit: form.creditLimit.trim() || null,
      notes: form.notes.trim() || null,
    };
    if (form.code.trim()) body.code = form.code.trim();
    try {
      const saved = await api<CustomerDetail>(
        customer ? `/sales/customers/${customer.id}` : '/sales/customers',
        { method: customer ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      );
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customer ? `Edit ${customer.name}` : 'New customer'}
      icon={UserRound}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className={salesBtnSecondary}>
            Cancel
          </button>
          <SaveButton
            type="button"
            onClick={() => void save()}
            busy={busy}
            savedAt={null}
            className={salesBtnPrimary}
          >
            {customer ? 'Save changes' : 'Create customer'}
          </SaveButton>
        </>
      }
    >
      <form onSubmit={save} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Name *" error={errors.name} className="sm:col-span-2">
          <input
            value={form.name}
            onChange={set('name')}
            className={salesInput}
            maxLength={200}
            autoFocus
          />
        </Field>
        <Field
          label="Code"
          error={errors.code}
          hint={customer ? undefined : 'Leave blank to generate C00001…'}
        >
          <input
            value={form.code}
            onChange={set('code')}
            className={clsx(salesInput, 'font-mono uppercase')}
            maxLength={30}
            placeholder="Auto"
          />
        </Field>
        <Field label="Tax ID">
          <input
            value={form.taxId}
            onChange={set('taxId')}
            className={clsx(salesInput, 'font-mono')}
            maxLength={50}
          />
        </Field>
        <Field label="E-mail" error={errors.email}>
          <input
            value={form.email}
            onChange={set('email')}
            className={salesInput}
            type="email"
            maxLength={200}
          />
        </Field>
        <Field label="Phone">
          <input
            value={form.phone}
            onChange={set('phone')}
            className={salesInput}
            type="tel"
            maxLength={50}
          />
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <textarea
            value={form.address}
            onChange={set('address')}
            rows={2}
            className={clsx(salesInput, 'resize-y')}
            maxLength={500}
          />
        </Field>
        <Field
          label="Payment terms (days)"
          error={errors.paymentTermDays}
          hint="0 = due on receipt"
        >
          <input
            value={form.paymentTermDays}
            onChange={set('paymentTermDays')}
            className={clsx(salesInput, 'tabular-nums')}
            inputMode="numeric"
          />
        </Field>
        <Field
          label="Credit limit"
          error={errors.creditLimit}
          hint="Blank = no limit. Orders above it need an override to be confirmed."
        >
          <input
            value={form.creditLimit}
            onChange={set('creditLimit')}
            className={clsx(salesInput, 'text-right tabular-nums')}
            inputMode="decimal"
            placeholder="No limit"
          />
        </Field>
        <Field label="Notes" className="sm:col-span-2">
          <textarea
            value={form.notes}
            onChange={set('notes')}
            rows={2}
            className={clsx(salesInput, 'resize-y')}
            maxLength={2000}
          />
        </Field>
        {error && (
          <div className="sm:col-span-2">
            <ErrorBanner message={error} />
          </div>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
