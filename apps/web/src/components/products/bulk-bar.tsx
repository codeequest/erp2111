'use client';

import { useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { Loader2, Percent, Printer, X } from 'lucide-react';
import type {
  BulkProductAction,
  BulkProductRequest,
  BulkProductResult,
  CategoryNode,
} from '@erp/shared';
import { focusRing } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useErrorText } from './ui';

/** Toolbar shown above the product table while rows are selected. */
export function BulkBar({
  ids,
  categories,
  onDone,
  onClear,
  onChangePrice,
}: {
  ids: string[];
  categories: CategoryNode[];
  onDone: (message: string) => void;
  onClear: () => void;
  /** Opens the bulk price dialog on the selection. */
  onChangePrice: () => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const errorText = useErrorText();
  const [mode, setMode] = useState<'category' | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: BulkProductAction, extra: Partial<BulkProductRequest> = {}) {
    setBusy(true);
    setError(null);
    try {
      const body: BulkProductRequest = { ids, action, ...extra };
      const res = await api<BulkProductResult>('/inventory/products/bulk', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setMode(null);
      onDone(
        t('bulk.done', { count: res.updated }) +
          (res.skipped ? ` ${t('bulk.skipped', { count: res.skipped })}` : ''),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const pill = clsx(
    'inline-flex h-11 items-center gap-1.5 rounded-md px-2.5 text-sm transition hover:bg-white/10 disabled:opacity-50 pointer-fine:h-8',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-dark',
  );

  return (
    <div
      role="region"
      aria-label={t('bulk.label')}
      className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-900 px-3 py-2 text-white"
    >
      <span className="text-sm font-medium" aria-live="polite">
        {t('bulk.selected', { count: ids.length })}
      </span>
      <span aria-hidden className="mx-1 h-4 w-px bg-white/20" />

      {mode === 'category' ? (
        <>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={clsx(
              'h-11 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900 pointer-fine:h-8',
              focusRing,
            )}
            aria-label={t('bulk.newCategory')}
          >
            <option value="">{t('form.noCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => run('setCategory', { categoryId: categoryId || null })}
            disabled={busy}
            className={clsx(pill, 'bg-white font-medium text-slate-900 hover:bg-slate-100')}
          >
            {tc('actions.apply')}
          </button>
          <button type="button" onClick={() => setMode(null)} className={pill}>
            {tc('actions.cancel')}
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => setMode('category')} disabled={busy} className={pill}>
            {t('bulk.setCategory')}
          </button>
          <button type="button" onClick={onChangePrice} disabled={busy} className={pill}>
            <Percent aria-hidden className="size-4" /> {t('bulk.changePrice')}
          </button>
          <button type="button" onClick={() => run('activate')} disabled={busy} className={pill}>
            {t('actions.activate')}
          </button>
          <button type="button" onClick={() => run('deactivate')} disabled={busy} className={pill}>
            {t('actions.deactivate')}
          </button>
          <Link href={`/inventory/products/labels?ids=${ids.join(',')}`} className={pill}>
            <Printer aria-hidden className="size-4" /> {t('bulk.printLabels')}
          </Link>
        </>
      )}

      {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {error && (
        <span role="alert" className="text-sm text-red-300">
          {error}
        </span>
      )}
      <button
        type="button"
        onClick={onClear}
        className={clsx(pill, 'ms-auto')}
        aria-label={t('bulk.clear')}
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
