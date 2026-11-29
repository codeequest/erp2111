'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, Loader2, Pencil, Percent, Plus, Power, Star, X } from 'lucide-react';
import type { TaxRateSettingRow } from '@erp/shared';
import { api } from '@/lib/api';
import { StatusBadge } from '@/components/page-header';
import {
  EmptyState,
  ErrorBanner,
  adminBtnPrimary,
  adminField,
  adminIconBtn,
  adminInput,
  card,
} from '@/components/admin/ui';

/** Same rule as the API: 0–100 with at most 2 decimals. */
const RATE = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;

export function TaxRateSettings() {
  const [rows, setRows] = useState<TaxRateSettingRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; rate: string } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(() => {
    return api<TaxRateSettingRow[]>('/settings/tax-rates')
      .then(setRows)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const rateOk = RATE.test(rate.trim());

  async function run(id: string | null, fn: () => Promise<unknown>) {
    setError(null);
    if (id) setRowBusy(id);
    else setBusy(true);
    try {
      await fn();
      await load();
      if (id) {
        setFlash(id);
        setTimeout(() => setFlash((f) => (f === id ? null : f)), 1200);
      }
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setRowBusy(null);
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !rateOk) return;
    const ok = await run(null, () =>
      api('/settings/tax-rates', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), rate: rate.trim() }),
      }),
    );
    if (ok) {
      setName('');
      setRate('');
    }
  }

  const patchRate = (id: string, body: Record<string, unknown>) =>
    api(`/settings/tax-rates/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const setDefault = (id: string | null) =>
    api('/settings/company', { method: 'PATCH', body: JSON.stringify({ defaultTaxRateId: id }) });

  return (
    <div className="space-y-4">
      <form
        onSubmit={add}
        className={clsx(card, 'animate-fade-up flex flex-wrap items-end gap-3 p-4')}
      >
        <label className="min-w-[12rem] flex-1">
          <span className="mb-1 block text-sm font-medium text-slate-700">New tax rate</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={adminInput}
            placeholder="e.g. VAT 19%"
            maxLength={50}
          />
        </label>
        <label className="w-32">
          <span className="mb-1 block text-sm font-medium text-slate-700">Rate</span>
          <span className="relative block">
            <input
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              className={clsx(
                adminInput,
                'pr-7 text-right tabular-nums',
                rate && !rateOk && 'border-red-400 focus:border-red-500 focus:ring-red-500/20',
              )}
              placeholder="19.00"
              inputMode="decimal"
              aria-invalid={!!rate && !rateOk}
            />
            <Percent className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
          </span>
        </label>
        <button
          type="submit"
          disabled={busy || !name.trim() || !rateOk}
          className={adminBtnPrimary}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Add
        </button>
        {rate && !rateOk && (
          <p className="animate-fade-up w-full text-xs text-red-600">
            Enter a percentage between 0 and 100 with at most 2 decimals.
          </p>
        )}
      </form>

      {error && <ErrorBanner message={error} />}

      <div className={clsx(card, 'overflow-hidden')}>
        {!rows ? (
          <Loader2 className="mx-auto my-10 size-6 animate-spin text-slate-400" />
        ) : rows.length === 0 ? (
          <EmptyState icon={Percent} title="No tax rates yet">
            Add the rates you invoice with, then mark the one you use most as the default.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5 text-right">Rate</th>
                  <th className="hidden px-4 py-2.5 text-right sm:table-cell">Products</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((t, i) => {
                  const isEditing = editing?.id === t.id;
                  const editOk = editing
                    ? RATE.test(editing.rate.trim()) && !!editing.name.trim()
                    : false;
                  return (
                    <tr
                      key={t.id}
                      style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}
                      className={clsx(
                        'animate-fade-up transition-colors',
                        flash === t.id ? 'bg-emerald-50' : 'hover:bg-slate-50/70',
                        !t.isActive && 'text-slate-400',
                      )}
                    >
                      <td className="px-4 py-2.5">
                        {isEditing ? (
                          <input
                            value={editing.name}
                            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                            className={clsx(adminField, 'w-full py-1.5')}
                            aria-label="Name"
                            maxLength={50}
                            autoFocus
                          />
                        ) : (
                          <span className="flex items-center gap-2 font-medium">
                            {t.name}
                            {t.isDefault && (
                              <span className="animate-pop inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-100 to-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-300/60">
                                <Star className="size-3 fill-amber-400 text-amber-500" /> Default
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {isEditing ? (
                          <input
                            value={editing.rate}
                            onChange={(e) => setEditing({ ...editing, rate: e.target.value })}
                            className={clsx(adminField, 'w-24 py-1.5 text-right')}
                            aria-label="Rate"
                            inputMode="decimal"
                          />
                        ) : (
                          `${Number(t.rate).toLocaleString(undefined, { maximumFractionDigits: 2 })} %`
                        )}
                      </td>
                      <td className="hidden px-4 py-2.5 text-right text-slate-500 tabular-nums sm:table-cell">
                        {t.productCount}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge active={t.isActive} />
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex justify-end gap-1">
                          {rowBusy === t.id ? (
                            <Loader2 className="m-1.5 size-4 animate-spin text-slate-400" />
                          ) : isEditing ? (
                            <>
                              <button
                                onClick={async () =>
                                  (await run(t.id, () =>
                                    patchRate(t.id, {
                                      name: editing.name.trim(),
                                      rate: editing.rate.trim(),
                                    }),
                                  )) && setEditing(null)
                                }
                                disabled={!editOk}
                                className={clsx(
                                  adminIconBtn,
                                  'text-emerald-600 hover:bg-emerald-50',
                                )}
                                aria-label="Save"
                              >
                                <Check className="size-4" />
                              </button>
                              <button
                                onClick={() => setEditing(null)}
                                className={adminIconBtn}
                                aria-label="Cancel"
                              >
                                <X className="size-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              {t.isActive && !t.isDefault && (
                                <button
                                  onClick={() => run(t.id, () => setDefault(t.id))}
                                  className={clsx(adminIconBtn, 'hover:text-amber-600')}
                                  title="Make this the default rate"
                                  aria-label={`Make ${t.name} the default rate`}
                                >
                                  <Star className="size-4" />
                                </button>
                              )}
                              {t.isDefault && (
                                <button
                                  onClick={() => run(t.id, () => setDefault(null))}
                                  className={clsx(adminIconBtn, 'text-amber-500')}
                                  title="Remove as default"
                                  aria-label="Remove as default"
                                >
                                  <Star className="size-4 fill-amber-400" />
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  setEditing({
                                    id: t.id,
                                    name: t.name,
                                    rate: Number(t.rate).toString(),
                                  })
                                }
                                className={adminIconBtn}
                                aria-label={`Edit ${t.name}`}
                                title="Edit"
                              >
                                <Pencil className="size-4" />
                              </button>
                              <button
                                onClick={() =>
                                  run(t.id, () => patchRate(t.id, { isActive: !t.isActive }))
                                }
                                disabled={t.isDefault && t.isActive}
                                className={clsx(adminIconBtn, t.isActive && 'hover:text-red-600')}
                                title={
                                  t.isDefault
                                    ? 'Choose another default before deactivating'
                                    : t.isActive
                                      ? 'Deactivate'
                                      : 'Activate'
                                }
                                aria-label={
                                  t.isActive ? `Deactivate ${t.name}` : `Activate ${t.name}`
                                }
                              >
                                <Power className="size-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">
        Changing a rate only affects documents created afterwards — issued invoices keep the rate
        they were issued with.
      </p>
    </div>
  );
}
