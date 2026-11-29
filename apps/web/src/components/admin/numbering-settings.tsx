'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Hash, Info, Loader2, RotateCcw } from 'lucide-react';
import {
  SEQUENCE_PADDING_MAX,
  SEQUENCE_PADDING_MIN,
  SEQUENCE_PREFIX_PATTERN,
  formatDocumentNumber,
  type DocumentSequenceRow,
} from '@erp/shared';
import { api } from '@/lib/api';
import {
  EmptyState,
  ErrorBanner,
  SaveButton,
  adminField,
  adminIconBtn,
  card,
} from '@/components/admin/ui';

type Draft = { prefix: string; padding: number };

export function NumberingSettings() {
  const [rows, setRows] = useState<DocumentSequenceRow[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const load = useCallback(
    () =>
      api<DocumentSequenceRow[]>('/settings/sequences')
        .then(setRows)
        .catch((e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (!rows) {
    return error ? (
      <ErrorBanner message={error} />
    ) : (
      <Loader2 className="mx-auto my-16 size-6 animate-spin text-slate-400" />
    );
  }

  const draftOf = (r: DocumentSequenceRow): Draft => drafts[r.id] ?? r;
  const changed = rows.filter((r) => {
    const d = drafts[r.id];
    return d && (d.prefix !== r.prefix || d.padding !== r.padding);
  });
  const invalid = changed.filter((r) => !SEQUENCE_PREFIX_PATTERN.test(draftOf(r).prefix));
  const prefixCounts = new Map<string, number>();
  rows.forEach((r) => {
    const p = draftOf(r).prefix.toUpperCase();
    prefixCounts.set(p, (prefixCounts.get(p) ?? 0) + 1);
  });
  const duplicate = (r: DocumentSequenceRow) =>
    (prefixCounts.get(draftOf(r).prefix.toUpperCase()) ?? 0) > 1;
  const hasDuplicates = rows.some(duplicate);

  const edit = (r: DocumentSequenceRow, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [r.id]: { ...draftOf(r), ...patch } }));

  async function saveAll() {
    if (!changed.length || invalid.length || hasDuplicates) return;
    setBusy(true);
    setError(null);
    try {
      // One at a time: a failure stops at the row that failed, the rest stay as drafts.
      for (const r of changed) {
        const d = draftOf(r);
        await api(`/settings/sequences/${r.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ prefix: d.prefix, padding: d.padding }),
        });
        setDrafts((all) => {
          const next = { ...all };
          delete next[r.id];
          return next;
        });
      }
      setSavedAt(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (rows.length === 0) {
    return (
      <div className={card}>
        <EmptyState icon={Hash} title="No numbering sequences">
          Run the database seed to create them.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="animate-fade-up flex gap-3 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-white p-4 text-sm text-sky-900">
        <Info className="mt-0.5 size-4 shrink-0 text-sky-600" />
        <p>
          Numbers look like <b className="font-mono">PREFIX-{rows[0].year}-00042</b> and restart at
          1 every year — the year keeps them unique. Numbers already issued keep their format; the
          counter itself can&apos;t be changed, so no number is ever issued twice.
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className={clsx(card, 'overflow-hidden')}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5">Document</th>
                <th className="px-4 py-2.5">Prefix</th>
                <th className="px-4 py-2.5">Digits</th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">
                  Issued {rows[0].year}
                </th>
                <th className="px-4 py-2.5">Next number</th>
                <th className="w-10 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => {
                const d = draftOf(r);
                const isChanged = changed.includes(r);
                const badPrefix = !SEQUENCE_PREFIX_PATTERN.test(d.prefix);
                const dup = duplicate(r);
                const preview = formatDocumentNumber(
                  d.prefix || '…',
                  r.year,
                  r.nextNumber,
                  d.padding,
                );
                return (
                  <tr
                    key={r.id}
                    style={{ animationDelay: `${Math.min(i, 14) * 25}ms` }}
                    className={clsx(
                      'animate-fade-up transition-colors',
                      isChanged ? 'bg-amber-50/50' : 'hover:bg-slate-50/70',
                    )}
                  >
                    <td className="px-4 py-2 font-medium whitespace-nowrap text-slate-800">
                      {r.label}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        value={d.prefix}
                        onChange={(e) =>
                          edit(r, { prefix: e.target.value.toUpperCase().replace(/\s/g, '') })
                        }
                        maxLength={15}
                        aria-label={`${r.label} prefix`}
                        aria-invalid={badPrefix || dup}
                        title={
                          badPrefix
                            ? 'Letters, digits or dashes; start and end with a letter or digit'
                            : dup
                              ? 'Another document type uses this prefix'
                              : undefined
                        }
                        className={clsx(
                          adminField,
                          'w-28 py-1.5 font-mono uppercase',
                          (badPrefix || dup) &&
                            'animate-shake border-red-400 focus:border-red-500 focus:ring-red-500/20',
                        )}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <select
                        value={d.padding}
                        onChange={(e) => edit(r, { padding: Number(e.target.value) })}
                        aria-label={`${r.label} digits`}
                        className={clsx(adminField, 'py-1.5')}
                      >
                        {Array.from(
                          { length: SEQUENCE_PADDING_MAX - SEQUENCE_PADDING_MIN + 1 },
                          (_, k) => k + SEQUENCE_PADDING_MIN,
                        ).map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="hidden px-4 py-2 text-right text-slate-500 tabular-nums md:table-cell">
                      {r.nextNumber - 1}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        key={preview}
                        className={clsx(
                          'animate-fade-up inline-block rounded-md px-2 py-1 font-mono text-xs whitespace-nowrap ring-1',
                          isChanged
                            ? 'bg-amber-100/70 text-amber-900 ring-amber-300/70'
                            : 'bg-slate-100 text-slate-700 ring-slate-200',
                        )}
                      >
                        {preview}
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      {isChanged && (
                        <button
                          onClick={() =>
                            setDrafts((all) => {
                              const next = { ...all };
                              delete next[r.id];
                              return next;
                            })
                          }
                          className={adminIconBtn}
                          aria-label={`Undo changes to ${r.label}`}
                          title="Undo"
                        >
                          <RotateCcw className="size-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3">
          <span className={clsx('text-xs', hasDuplicates ? 'text-red-600' : 'text-slate-500')}>
            {hasDuplicates
              ? 'Two document types can’t share a prefix.'
              : changed.length
                ? `${changed.length} unsaved change${changed.length > 1 ? 's' : ''}`
                : 'All changes saved'}
          </span>
          <SaveButton
            type="button"
            onClick={saveAll}
            busy={busy}
            savedAt={savedAt}
            disabled={!changed.length || invalid.length > 0 || hasDuplicates}
          />
        </div>
      </div>
    </div>
  );
}
