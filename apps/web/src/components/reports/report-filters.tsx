'use client';

import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type { ReportGranularity } from '@erp/shared';
import { Button, Card, Field, Input, Select } from '@/components/ui';
import { useT } from '@/i18n/provider';

export interface ReportFilterValue {
  from: string;
  to: string;
  granularity: ReportGranularity;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function presetRange(preset: 'thisMonth' | 'lastMonth' | 'thisYear', now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (preset === 'thisMonth') return { from: ymd(new Date(y, m, 1)), to: ymd(now) };
  if (preset === 'lastMonth') return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  return { from: ymd(new Date(y, 0, 1)), to: ymd(now) };
}

/**
 * Date range (with presets), optional day / month switch and the Excel export button.
 * `dated` = false hides the dates (low-stock report).
 */
export function ReportFilters({
  value,
  onChange,
  dated = true,
  showGranularity = false,
  onExport,
  exporting,
  exportDisabled,
}: {
  value: ReportFilterValue;
  onChange: (v: ReportFilterValue) => void;
  dated?: boolean;
  showGranularity?: boolean;
  onExport: () => void;
  exporting?: boolean;
  exportDisabled?: boolean;
}) {
  const t = useT('reports');
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const invalid = !draft.from || !draft.to || draft.from > draft.to;

  function apply(next: ReportFilterValue) {
    setDraft(next);
    onChange(next);
  }

  return (
    <Card className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-end">
      {dated && (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid) apply(draft);
          }}
        >
          <Field label={t('filters.from')} className="sm:w-44">
            <Input
              type="date"
              value={draft.from}
              max={draft.to || undefined}
              onChange={(e) => setDraft({ ...draft, from: e.target.value })}
            />
          </Field>
          <Field label={t('filters.to')} className="sm:w-44">
            <Input
              type="date"
              value={draft.to}
              min={draft.from || undefined}
              onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={invalid}>
            {t('filters.apply')}
          </Button>
          <div className="flex flex-wrap gap-1">
            {(['thisMonth', 'lastMonth', 'thisYear'] as const).map((p) => (
              <Button key={p} type="button" variant="ghost" size="sm" onClick={() => apply({ ...draft, ...presetRange(p) })}>
                {t(`filters.${p}`)}
              </Button>
            ))}
          </div>
        </form>
      )}
      {showGranularity && (
        <Field label={t('filters.granularity')} className="sm:w-40">
          <Select
            value={value.granularity}
            onChange={(e) => apply({ ...draft, granularity: e.target.value as ReportGranularity })}
          >
            <option value="day">{t('filters.day')}</option>
            <option value="month">{t('filters.month')}</option>
          </Select>
        </Field>
      )}
      <div className="md:ms-auto">
        <Button
          variant="secondary"
          icon={FileSpreadsheet}
          loading={exporting}
          disabled={exportDisabled}
          onClick={onExport}
          className="w-full md:w-auto"
        >
          {t('export')}
        </Button>
      </div>
    </Card>
  );
}
