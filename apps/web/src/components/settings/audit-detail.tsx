'use client';

import clsx from 'clsx';
import type { AuditLogItem } from '@erp/shared';
import { useFormat, useT } from '@/i18n/provider';
import { Button, Modal } from '@/components/ui';

type Plain = Record<string, unknown>;

const isPlain = (v: unknown): v is Plain =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export interface AuditDiffRow {
  field: string;
  before: unknown;
  after: unknown;
  changed: boolean;
}

/** Field-by-field comparison of two JSON snapshots (keys of both, in first-seen order). */
export function diffAudit(before: unknown, after: unknown): AuditDiffRow[] | null {
  if ((before != null && !isPlain(before)) || (after != null && !isPlain(after))) return null;
  const b = (before ?? {}) as Plain;
  const a = (after ?? {}) as Plain;
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].map((field) => ({
    field,
    before: b[field],
    after: a[field],
    changed: JSON.stringify(b[field] ?? null) !== JSON.stringify(a[field] ?? null),
  }));
}

/** Translated labels for entities and actions (raw value when unknown). */
export function useAuditLabels() {
  const t = useT('settings');
  return {
    entity: (e: string) => t.raw(`audit.entities.${e}`, undefined, e),
    action: (a: string) => t.raw(`audit.actions.${a}`, undefined, a),
    field: (k: string) => t.raw(`audit.fields.${k}`, undefined, k),
  };
}

function Value({ value }: { value: unknown }) {
  const t = useT('settings');
  if (value === undefined || value === null || value === '')
    return <span className="text-slate-400">{t('common:labels.emptyValue')}</span>;
  if (typeof value === 'boolean') return <>{value ? t('common:labels.yes') : t('common:labels.no')}</>;
  if (typeof value === 'string' && /^[A-Z][A-Z_]+$/.test(value) && t.has(`docTypes.${value}`))
    return <>{t.raw(`docTypes.${value}`)}</>;
  if (typeof value === 'object')
    return (
      <pre dir="ltr" className="text-start text-xs whitespace-pre-wrap break-all">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  return (
    <span dir="auto" className="break-words">
      {String(value)}
    </span>
  );
}

export function AuditDetailModal({ item, onClose }: { item: AuditLogItem; onClose: () => void }) {
  const t = useT('settings');
  const f = useFormat();
  const labels = useAuditLabels();
  const rows = diffAudit(item.before, item.after);

  return (
    <Modal
      open
      onClose={onClose}
      size="2xl"
      title={t('audit.detailTitle', { action: labels.action(item.action), entity: labels.entity(item.entity) })}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common:actions.close')}
        </Button>
      }
    >
      <dl className="mb-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">{t('audit.when')}</dt>
          <dd className="text-slate-900">{f.dateTime(item.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t('audit.user')}</dt>
          <dd className="text-slate-900">
            {item.user ? (
              <>
                {item.user.fullName}{' '}
                <span dir="ltr" className="text-slate-500">
                  ({item.user.email})
                </span>
              </>
            ) : (
              t('audit.system')
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t('audit.entityId')}</dt>
          <dd dir="ltr" className="text-start font-mono text-xs break-all text-slate-900 rtl:text-end">
            {item.entityId ?? '—'}
          </dd>
        </div>
        {item.ip && (
          <div>
            <dt className="text-xs text-slate-500">{t('audit.ip')}</dt>
            <dd dir="ltr" className="text-start font-mono text-xs text-slate-900 rtl:text-end">
              {item.ip}
            </dd>
          </div>
        )}
      </dl>

      {rows === null ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {(['before', 'after'] as const).map((k) => (
            <div key={k}>
              <p className="mb-1 text-xs font-semibold text-slate-600">{t(`audit.${k}`)}</p>
              <div className="rounded-lg bg-slate-50 p-3">
                <Value value={item[k]} />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="text-slate-500">{t('audit.noData')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('audit.details')}</caption>
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th scope="col" className="h-10 px-3 text-start">{t('audit.field')}</th>
                {item.before != null && (
                  <th scope="col" className="h-10 px-3 text-start">{t('audit.before')}</th>
                )}
                <th scope="col" className="h-10 px-3 text-start">{t('audit.after')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.field} className={clsx('border-t border-slate-100 align-top', r.changed && 'bg-amber-50/60')}>
                  <th scope="row" className="px-3 py-2 text-start font-medium text-slate-900">
                    {labels.field(r.field)}
                    {r.changed && item.before != null && (
                      <span className="sr-only"> ({t('audit.changed')})</span>
                    )}
                  </th>
                  {item.before != null && (
                    <td className={clsx('px-3 py-2', r.changed ? 'text-red-800' : 'text-slate-700')}>
                      <span className={clsx(r.changed && 'line-through decoration-red-300')}>
                        <Value value={r.before} />
                      </span>
                    </td>
                  )}
                  <td className={clsx('px-3 py-2', r.changed ? 'font-medium text-emerald-800' : 'text-slate-700')}>
                    <Value value={r.after} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
