'use client';

import { useState } from 'react';
import { Pencil, Percent, Plus, Star } from 'lucide-react';
import type { SettingsCompany, TaxRateRow } from '@erp/shared';
import { ApiRequestError, api } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  DataTable,
  EmptyState,
  Field,
  Input,
  Modal,
  StatusBadge,
  Tooltip,
  type DataTableColumn,
  useToast,
} from '@/components/ui';
import { useErrorText } from './shared';

/** Same rule as the API DTO: 0–100, at most 2 decimals. */
export const TAX_RATE_PATTERN = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

export function TaxRatesTab({
  company,
  taxRates,
  onRatesChange,
  onCompanyChange,
}: {
  company: SettingsCompany;
  taxRates: TaxRateRow[];
  onRatesChange: (rows: TaxRateRow[]) => void;
  onCompanyChange: (c: SettingsCompany) => void;
}) {
  const t = useT('settings');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const [editing, setEditing] = useState<TaxRateRow | 'new' | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const replace = (row: TaxRateRow) =>
    onRatesChange(taxRates.map((r) => (r.id === row.id ? row : r)));

  async function toggleActive(row: TaxRateRow) {
    setBusyId(row.id);
    setError(null);
    try {
      const updated = await api<TaxRateRow>(`/settings/tax-rates/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      replace(updated);
      toast.success(updated.isActive ? t('taxRates.activated') : t('taxRates.deactivated'));
    } catch (e) {
      setError(errorText(e, t('common:errors.saveFailed')));
    } finally {
      setBusyId(null);
    }
  }

  async function makeDefault(row: TaxRateRow) {
    setBusyId(row.id);
    setError(null);
    try {
      const updated = await api<SettingsCompany>(`/settings/tax-rates/${row.id}/default`, {
        method: 'POST',
      });
      onCompanyChange(updated);
      toast.success(t('taxRates.defaultSet', { name: row.name }));
    } catch (e) {
      setError(errorText(e, t('common:errors.saveFailed')));
    } finally {
      setBusyId(null);
    }
  }

  const columns: DataTableColumn<TaxRateRow>[] = [
    {
      key: 'name',
      header: t('taxRates.name'),
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-2 font-medium text-slate-900">
          {r.name}
          {r.id === company.defaultTaxRateId && (
            <StatusBadge status="default" tone="info" label={t('taxRates.defaultBadge')} />
          )}
        </span>
      ),
    },
    {
      key: 'rate',
      header: t('taxRates.rate'),
      align: 'end',
      width: '8rem',
      cell: (r) => f.percent(r.rate, true),
    },
    {
      key: 'status',
      header: t('taxRates.status'),
      width: '9rem',
      cell: (r) => <StatusBadge status={r.isActive ? 'active' : 'inactive'} />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common:labels.actions')}</span>,
      align: 'end',
      cell: (r) => {
        const isDefault = r.id === company.defaultTaxRateId;
        const busy = busyId === r.id;
        const toggle = (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || (isDefault && r.isActive)}
            onClick={() => toggleActive(r)}
          >
            {r.isActive ? t('taxRates.deactivate') : t('taxRates.activate')}
          </Button>
        );
        return (
          <div
            role="group"
            aria-label={t('taxRates.rowActions', { name: r.name })}
            className="flex flex-wrap justify-end gap-2"
          >
            {!isDefault && r.isActive && (
              <Button
                size="sm"
                variant="ghost"
                icon={Star}
                loading={busy}
                onClick={() => makeDefault(r)}
              >
                {t('taxRates.setDefault')}
              </Button>
            )}
            {isDefault && r.isActive ? (
              <Tooltip content={t('taxRates.defaultLocked')}>
                <span tabIndex={0} className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                  {toggle}
                </span>
              </Tooltip>
            ) : (
              toggle
            )}
            <Button
              size="icon"
              variant="ghost"
              icon={Pencil}
              aria-label={t('taxRates.edit', { name: r.name })}
              onClick={() => setEditing(r)}
            />
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Card>
        <CardHeader
          title={t('taxRates.title')}
          description={t('taxRates.description')}
          actions={
            <Button icon={Plus} onClick={() => setEditing('new')}>
              {t('taxRates.new')}
            </Button>
          }
        />
        <DataTable
          columns={columns}
          rows={taxRates}
          rowKey={(r) => r.id}
          caption={t('taxRates.title')}
          empty={
            <EmptyState
              icon={Percent}
              module="admin"
              title={t('taxRates.emptyTitle')}
              description={t('taxRates.emptyBody')}
            />
          }
        />
      </Card>
      {editing && (
        <TaxRateModal
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(row, created) => {
            if (created) onRatesChange([...taxRates, row]);
            else replace(row);
            setEditing(null);
            toast.success(created ? t('taxRates.created') : t('taxRates.updated'));
          }}
        />
      )}
    </div>
  );
}

function TaxRateModal({
  row,
  onClose,
  onSaved,
}: {
  row: TaxRateRow | null;
  onClose: () => void;
  onSaved: (row: TaxRateRow, created: boolean) => void;
}) {
  const t = useT('settings');
  const errorText = useErrorText();
  const [name, setName] = useState(row?.name ?? '');
  const [rate, setRate] = useState(row?.rate ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedRate = rate.trim().replace(',', '.');
  const nameError =
    !name.trim() || name.trim().length > 50 ? t('taxRates.invalid.name') : null;
  const rateError = TAX_RATE_PATTERN.test(normalizedRate) ? null : t('taxRates.invalid.rate');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError(null);
    if (nameError || rateError) return;
    setSaving(true);
    try {
      const body = JSON.stringify({ name: name.trim(), rate: normalizedRate });
      const saved = row
        ? await api<TaxRateRow>(`/settings/tax-rates/${row.id}`, { method: 'PATCH', body })
        : await api<TaxRateRow>('/settings/tax-rates', { method: 'POST', body });
      onSaved(saved, !row);
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status === 409
          ? t('errors.nameTaken')
          : errorText(err, t('common:errors.saveFailed')),
      );
    } finally {
      setSaving(false);
    }
  }

  const formId = 'tax-rate-form';
  return (
    <Modal
      open
      onClose={onClose}
      loading={saving}
      size="sm"
      title={row ? t('taxRates.editTitle') : t('taxRates.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common:actions.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {row ? t('common:actions.save') : t('common:actions.create')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={t('taxRates.name')} required error={submitted ? nameError : null}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} autoFocus />
        </Field>
        <Field
          label={t('taxRates.rate')}
          hint={t('taxRates.rateHint')}
          required
          error={submitted ? rateError : null}
        >
          <Input numeric value={rate} onChange={(e) => setRate(e.target.value)} dir="ltr" />
        </Field>
      </form>
    </Modal>
  );
}
