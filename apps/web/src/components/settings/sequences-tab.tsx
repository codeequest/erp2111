'use client';

import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import {
  SEQUENCE_PADDING_MAX,
  SEQUENCE_PADDING_MIN,
  SEQUENCE_PREFIX_PATTERN,
  formatSequenceNumber,
  type SettingsSequenceRow,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useFormat, useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Checkbox,
  DataTable,
  Field,
  Input,
  Modal,
  Select,
  type DataTableColumn,
  useToast,
} from '@/components/ui';
import { useErrorText } from './shared';

const LIMITS = { min: SEQUENCE_PADDING_MIN, max: SEQUENCE_PADDING_MAX };

export function SequencesTab() {
  const t = useT('settings');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [rows, setRows] = useState<SettingsSequenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<SettingsSequenceRow | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api<SettingsSequenceRow[]>(`/settings/sequences?year=${year}`)
      .then((r) => !cancelled && setRows(r))
      .catch((e) => !cancelled && setError(errorText(e, t('common:errors.loadFailed'))))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [year, reload, errorText, t]);

  const typeLabel = (r: SettingsSequenceRow) => t.raw(`docTypes.${r.docType}`, undefined, r.docType);

  const columns: DataTableColumn<SettingsSequenceRow>[] = [
    {
      key: 'type',
      header: t('numbering.type'),
      cell: (r) => <span className="font-medium text-slate-900">{typeLabel(r)}</span>,
    },
    {
      key: 'prefix',
      header: t('numbering.prefix'),
      cell: (r) => (
        <code dir="ltr" className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
          {r.prefix}
        </code>
      ),
    },
    {
      key: 'padding',
      header: t('numbering.padding'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (r) => f.number(r.padding),
    },
    {
      key: 'includeYear',
      header: t('numbering.includeYear'),
      className: 'hidden md:table-cell',
      cell: (r) => (r.includeYear ? t('common:labels.yes') : t('common:labels.no')),
    },
    {
      key: 'next',
      header: t('numbering.nextNumber'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (r) => f.number(r.nextNumber, { useGrouping: false }),
    },
    {
      key: 'preview',
      header: t('numbering.preview'),
      cell: (r) => (
        <span dir="ltr" className="font-mono text-sm text-slate-900">
          {r.preview}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common:labels.actions')}</span>,
      align: 'end',
      width: '4rem',
      cell: (r) => (
        <Button
          size="icon"
          variant="ghost"
          icon={Pencil}
          aria-label={t('numbering.edit', { type: typeLabel(r) })}
          onClick={() => setEditing(r)}
        />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {error && (
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="secondary" onClick={() => setReload((n) => n + 1)}>
              {t('common:actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <Card>
        <CardHeader
          title={t('numbering.title')}
          description={t('numbering.description')}
          actions={
            <Field label={t('numbering.year')} hideLabel className="w-28">
              <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
                {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
          }
        />
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          loading={loading}
          caption={t('numbering.title')}
        />
      </Card>
      {editing && (
        <SequenceModal
          row={editing}
          label={typeLabel(editing)}
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setRows((prev) => prev.map((r) => (r.id === row.id ? row : r)));
            setEditing(null);
            toast.success(t('numbering.saved'));
          }}
        />
      )}
    </div>
  );
}

function SequenceModal({
  row,
  label,
  onClose,
  onSaved,
}: {
  row: SettingsSequenceRow;
  label: string;
  onClose: () => void;
  onSaved: (row: SettingsSequenceRow) => void;
}) {
  const t = useT('settings');
  const errorText = useErrorText();
  const [prefix, setPrefix] = useState(row.prefix);
  const [padding, setPadding] = useState(String(row.padding));
  const [includeYear, setIncludeYear] = useState(row.includeYear);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pad = Number(padding);
  const prefixError = SEQUENCE_PREFIX_PATTERN.test(prefix.trim())
    ? null
    : t('numbering.invalid.prefix');
  const paddingError =
    /^\d+$/.test(padding.trim()) && pad >= LIMITS.min && pad <= LIMITS.max
      ? null
      : t('numbering.invalid.padding', LIMITS);
  const preview =
    prefixError || paddingError
      ? '—'
      : formatSequenceNumber(prefix.trim(), row.year, row.nextNumber, pad, includeYear);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (prefixError || paddingError) return;
    setSaving(true);
    try {
      const saved = await api<SettingsSequenceRow>(`/settings/sequences/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ prefix: prefix.trim(), padding: pad, includeYear }),
      });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err, t('common:errors.saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  const formId = 'sequence-form';
  return (
    <Modal
      open
      onClose={onClose}
      loading={saving}
      title={t('numbering.editTitle', { type: label })}
      description={t('numbering.description')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common:actions.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving} disabled={!!(prefixError || paddingError)}>
            {t('common:actions.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {error && (
          <Alert tone="error" className="sm:col-span-2">
            {error}
          </Alert>
        )}
        <Field label={t('numbering.prefix')} hint={t('numbering.prefixHint')} required error={prefixError}>
          <Input
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
            maxLength={12}
            dir="ltr"
            className="font-mono"
            autoFocus
          />
        </Field>
        <Field
          label={t('numbering.padding')}
          hint={t('numbering.paddingHint', LIMITS)}
          required
          error={paddingError}
        >
          <Input
            numeric
            inputMode="numeric"
            value={padding}
            onChange={(e) => setPadding(e.target.value)}
            maxLength={2}
            dir="ltr"
          />
        </Field>
        <Checkbox
          className="sm:col-span-2"
          label={t('numbering.includeYearLabel')}
          checked={includeYear}
          onChange={(e) => setIncludeYear(e.target.checked)}
        />
        <div className="rounded-lg bg-slate-50 p-3 sm:col-span-2" aria-live="polite">
          <p className="text-xs text-slate-500">{t('numbering.previewLabel')}</p>
          <p dir="ltr" className="mt-1 text-start font-mono text-lg font-semibold text-slate-900 rtl:text-end">
            {preview}
          </p>
        </div>
      </form>
    </Modal>
  );
}
