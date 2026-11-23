'use client';

import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import type { HistoryEntry } from '@erp/shared';
import { Alert, Card, CardBody, CardHeader, Spinner } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useErrorText } from './ui';

const INITIAL = 8;

/**
 * Who changed what and when. `version` changes whenever the product is saved
 * on this page, so the list reloads.
 */
export function ProductHistoryCard({ productId, version }: { productId: string; version: string }) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    api<HistoryEntry[]>(`/inventory/products/${productId}/history`)
      .then(setEntries)
      .catch((e) => setError(errorText(e)));
  }, [productId, version, errorText]);

  const visible = showAll ? entries : entries?.slice(0, INITIAL);

  function actionLabel(action: string) {
    // "bulk price 5%" carries the percentage.
    const m = /^bulk price (-?[\d.]+)%$/.exec(action);
    if (m) return t('history.actions.bulkPrice', { percent: f.percent(m[1], true) });
    return t.raw(`history.actions.${action.replaceAll(' ', '_')}`, undefined, action);
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <History aria-hidden className="size-4 text-slate-400" /> {t('history.title')}
          </span>
        }
      />
      <CardBody>
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : !visible ? (
          <Spinner label={tc('labels.loading')} />
        ) : visible.length === 0 ? (
          <p className="text-sm text-slate-500">{t('history.empty')}</p>
        ) : (
          <ol className="relative space-y-4 border-s border-slate-200 ps-4">
            {visible.map((h) => (
              <li key={h.id} className="relative">
                <span
                  aria-hidden
                  className="absolute top-1.5 -start-[1.3rem] size-2 rounded-full bg-slate-300 ring-4 ring-white"
                />
                <p className="text-sm">
                  <span className="font-medium text-slate-900">{actionLabel(h.action)}</span>
                  <span className="text-slate-500">
                    {' '}
                    · {h.user ?? t('history.unknownUser')} · {f.dateTime(h.createdAt)}
                  </span>
                </p>
                {h.action !== 'create' && h.changes.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
                    {h.changes.map((c) => (
                      <li key={c.field}>
                        {t.raw(`history.fields.${c.field}`, undefined, c.field)}:{' '}
                        <span className="text-slate-400 line-through">
                          {c.from ?? t('history.emptyValue')}
                        </span>{' '}
                        <span aria-hidden className="inline-block rtl:rotate-180">→</span>{' '}
                        <span className="font-medium text-slate-800">
                          {c.to ?? t('history.emptyValue')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        )}
        {entries && entries.length > INITIAL && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="mt-3 rounded text-xs font-medium text-mod-inventory-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {showAll ? t('history.showFewer') : t('history.showAll', { count: entries.length })}
          </button>
        )}
      </CardBody>
    </Card>
  );
}
