'use client';

import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { Check, Pencil, Plus, X } from 'lucide-react';
import type { CategoryNode, TaxRateRow, UnitRow } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Tabs,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ActiveBadge, normaliseDecimal, useErrorText } from '@/components/products/ui';

type Tab = 'categories' | 'units' | 'taxes';

const th = 'h-10 px-4 text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case';

export default function CatalogueSetupPage() {
  const t = useT('products');
  const { can } = useAuth();
  const canWrite = can('inventory.product.write');
  const canTaxes = can('admin.settings.manage');
  const [tab, setTab] = useState<Tab>('categories');

  const items = [
    { key: 'categories', label: t('setup.tabs.categories') },
    { key: 'units', label: t('setup.tabs.units') },
    ...(canTaxes ? [{ key: 'taxes', label: t('setup.tabs.taxes') }] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: t('setup.title') }]}
        title={t('setup.title')}
        subtitle={t('setup.subtitle')}
      />

      <Tabs items={items} value={tab} onChange={(k) => setTab(k as Tab)} label={t('setup.title')}>
        <div className="pt-4">
          {tab === 'categories' && <CategoriesTab canWrite={canWrite} />}
          {tab === 'units' && <UnitsTab canWrite={canWrite} />}
          {tab === 'taxes' && canTaxes && <TaxRatesTab />}
        </div>
      </Tabs>
    </div>
  );
}

function useRunner() {
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      setError(null);
      try {
        await fn();
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      }
    },
    [errorText],
  );
  return { error, setError, run, errorText };
}

// ── Categories ────────────────────────────────────────────────────────────────

function CategoriesTab({ canWrite }: { canWrite: boolean }) {
  const t = useT('products');
  const tc = useT('common');
  const toast = useToast();
  const { error, setError, run, errorText } = useRunner();
  const [rows, setRows] = useState<CategoryNode[] | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(() => {
    api<CategoryNode[]>('/inventory/categories?includeInactive=true')
      .then(setRows)
      .catch((e) => setError(errorText(e)));
  }, [errorText, setError]);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const ok = await run(() =>
      api('/inventory/categories', {
        method: 'POST',
        body: JSON.stringify({ name, parentId: parentId || null }),
      }),
    );
    setBusy(false);
    if (ok) {
      setName('');
      toast.success(tc('toast.created'));
      load();
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    const ok = await run(() =>
      api(`/inventory/categories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    );
    if (ok) {
      setEditing(null);
      load();
    }
    return ok;
  }

  return (
    <div className="space-y-4">
      {canWrite && (
        <Card>
          <form onSubmit={add} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
            <Field label={t('setup.newCategory')} className="flex-1">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('setup.categoryPlaceholder')}
                maxLength={100}
              />
            </Field>
            <Field label={t('setup.inside')} className="flex-1">
              <Select value={parentId} onChange={(e) => setParentId(e.target.value)}>
                <option value="">{t('setup.topLevel')}</option>
                {rows
                  ?.filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.path}
                    </option>
                  ))}
              </Select>
            </Field>
            <Button type="submit" icon={Plus} loading={busy} disabled={!name.trim()}>
              {tc('actions.add')}
            </Button>
          </form>
        </Card>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        {!rows ? (
          <Spinner label={tc('labels.loading')} className="py-10" />
        ) : rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">{t('setup.noCategories')}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((c) =>
              editing === c.id ? (
                <CategoryEditor
                  key={c.id}
                  category={c}
                  all={rows}
                  onCancel={() => setEditing(null)}
                  onSave={(body) => patch(c.id, body)}
                />
              ) : (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                  <span
                    style={{ paddingInlineStart: `${c.depth * 1.5}rem` }}
                    className={clsx('min-w-0 flex-1', !c.isActive && 'text-slate-500')}
                  >
                    {c.depth > 0 && (
                      <span aria-hidden className="me-1.5 inline-block text-slate-300 rtl:-scale-x-100">
                        └
                      </span>
                    )}
                    <span className="font-medium">{c.name}</span>
                  </span>
                  <span className="text-xs text-slate-500">
                    {t('setup.productCount', { count: c.productCount })}
                  </span>
                  <ActiveBadge active={c.isActive} />
                  {canWrite && (
                    <span className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Pencil}
                        onClick={() => setEditing(c.id)}
                        aria-label={t('setup.editItem', { name: c.name })}
                      />
                      <Button variant="ghost" size="sm" onClick={() => patch(c.id, { isActive: !c.isActive })}>
                        {c.isActive ? t('actions.deactivate') : t('actions.activate')}
                      </Button>
                    </span>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </Card>
      <p className="text-xs text-slate-500">{t('setup.categoriesHint')}</p>
    </div>
  );
}

function CategoryEditor({
  category,
  all,
  onCancel,
  onSave,
}: {
  category: CategoryNode;
  all: CategoryNode[];
  onCancel: () => void;
  onSave: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const t = useT('products');
  const tc = useT('common');
  const [name, setName] = useState(category.name);
  const [parentId, setParentId] = useState(category.parentId ?? '');
  // A category cannot move inside itself or its own sub-categories.
  const blocked = new Set([category.id]);
  for (const c of all) if (c.parentId && blocked.has(c.parentId)) blocked.add(c.id);

  return (
    <li className="flex flex-wrap items-center gap-2 bg-slate-50 px-4 py-2.5">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="min-w-40 flex-1"
        aria-label={t('setup.categoryName')}
        autoFocus
      />
      <div className="w-56">
        <Select
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
          aria-label={t('setup.parent')}
        >
          <option value="">{t('setup.topLevel')}</option>
          {all
            .filter((c) => !blocked.has(c.id))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
        </Select>
      </div>
      <Button
        variant="ghost"
        size="icon"
        icon={Check}
        className="text-emerald-700"
        onClick={() => onSave({ name, parentId: parentId || null })}
        aria-label={tc('actions.save')}
      />
      <Button variant="ghost" size="icon" icon={X} onClick={onCancel} aria-label={tc('actions.cancel')} />
    </li>
  );
}

// ── Units ─────────────────────────────────────────────────────────────────────

function UnitsTab({ canWrite }: { canWrite: boolean }) {
  const t = useT('products');
  const tc = useT('common');
  const toast = useToast();
  const { error, setError, run, errorText } = useRunner();
  const [rows, setRows] = useState<UnitRow[] | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(() => {
    api<UnitRow[]>('/inventory/units')
      .then(setRows)
      .catch((e) => setError(errorText(e)));
  }, [errorText, setError]);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await run(() =>
      api('/inventory/units', { method: 'POST', body: JSON.stringify({ code, name }) }),
    );
    setBusy(false);
    if (ok) {
      setCode('');
      setName('');
      toast.success(tc('toast.created'));
      load();
    }
  }

  async function rename() {
    if (!editing) return;
    const ok = await run(() =>
      api(`/inventory/units/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editing.name }),
      }),
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  return (
    <div className="space-y-4">
      {canWrite && (
        <Card>
          <form onSubmit={add} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
            <Field label={tc('labels.code')} className="sm:w-32">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="font-mono"
                dir="ltr"
                placeholder="CTN"
                maxLength={10}
              />
            </Field>
            <Field label={tc('labels.name')} className="flex-1">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('setup.unitPlaceholder')}
                maxLength={50}
              />
            </Field>
            <Button type="submit" icon={Plus} loading={busy} disabled={!code.trim() || !name.trim()}>
              {t('setup.addUnit')}
            </Button>
          </form>
        </Card>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('setup.tabs.units')}</caption>
          <thead className="bg-slate-50">
            <tr>
              <th scope="col" className={clsx(th, 'text-start')}>
                {tc('labels.code')}
              </th>
              <th scope="col" className={clsx(th, 'text-start')}>
                {tc('labels.name')}
              </th>
              <th scope="col" className={clsx(th, 'text-end')}>
                {t('setup.usedBy')}
              </th>
              {canWrite && (
                <th scope="col" className={clsx(th, 'relative w-24')}>
                  <span className="sr-only">{tc('labels.actions')}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows?.map((u) => (
              <tr key={u.id}>
                <td dir="ltr" className="px-4 py-2.5 text-start font-mono text-xs">
                  {u.code}
                </td>
                <td className="px-4 py-2.5">
                  {editing?.id === u.id ? (
                    <span className="flex items-center gap-2">
                      <Input
                        value={editing.name}
                        onChange={(e) => setEditing({ id: u.id, name: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && rename()}
                        aria-label={t('setup.unitName')}
                        autoFocus
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Check}
                        className="text-emerald-700"
                        onClick={rename}
                        aria-label={tc('actions.save')}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={X}
                        onClick={() => setEditing(null)}
                        aria-label={tc('actions.cancel')}
                      />
                    </span>
                  ) : (
                    u.name
                  )}
                </td>
                <td className="px-4 py-2.5 text-end text-slate-500">
                  {t('setup.productCount', { count: u.productCount })}
                </td>
                {canWrite && (
                  <td className="px-4 py-2.5 text-end">
                    {editing?.id !== u.id && (
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Pencil}
                        onClick={() => setEditing({ id: u.id, name: u.name })}
                        aria-label={t('setup.renameItem', { name: u.code })}
                      />
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <Spinner label={tc('labels.loading')} className="py-10" />}
      </Card>
      <p className="text-xs text-slate-500">{t('setup.unitsHint')}</p>
    </div>
  );
}

// ── Tax rates ─────────────────────────────────────────────────────────────────

function TaxRatesTab() {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const { error, setError, run, errorText } = useRunner();
  const [rows, setRows] = useState<TaxRateRow[] | null>(null);
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<TaxRateRow[]>('/settings/tax-rates')
      .then(setRows)
      .catch((e) => setError(errorText(e)));
  }, [errorText, setError]);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await run(() =>
      api('/settings/tax-rates', {
        method: 'POST',
        body: JSON.stringify({ name, rate: normaliseDecimal(rate) }),
      }),
    );
    setBusy(false);
    if (ok) {
      setName('');
      setRate('');
      toast.success(tc('toast.created'));
      load();
    }
  }

  async function toggle(r: TaxRateRow) {
    if (
      await run(() =>
        api(`/settings/tax-rates/${r.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: !r.isActive }),
        }),
      )
    )
      load();
  }

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={add} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
          <Field label={tc('labels.name')} className="flex-1">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('setup.taxPlaceholder')}
              maxLength={50}
            />
          </Field>
          <Field label={t('setup.rate')} className="sm:w-32">
            <Input numeric value={rate} onChange={(e) => setRate(e.target.value)} placeholder="19" />
          </Field>
          <Button type="submit" icon={Plus} loading={busy} disabled={!name.trim() || !rate.trim()}>
            {t('setup.addRate')}
          </Button>
        </form>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('setup.tabs.taxes')}</caption>
          <thead className="bg-slate-50">
            <tr>
              <th scope="col" className={clsx(th, 'text-start')}>
                {tc('labels.name')}
              </th>
              <th scope="col" className={clsx(th, 'text-end')}>
                {t('setup.rate')}
              </th>
              <th scope="col" className={clsx(th, 'text-start')}>
                {tc('labels.status')}
              </th>
              <th scope="col" className={clsx(th, 'relative w-28')}>
                <span className="sr-only">{tc('labels.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows?.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-2.5 font-medium">{r.name}</td>
                <td className="px-4 py-2.5 text-end tabular-nums">{f.percent(r.rate, true)}</td>
                <td className="px-4 py-2.5">
                  <ActiveBadge active={r.isActive} />
                </td>
                <td className="px-4 py-2.5 text-end">
                  <Button variant="secondary" size="sm" onClick={() => toggle(r)}>
                    {r.isActive ? t('actions.deactivate') : t('actions.activate')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows?.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-slate-500">{t('setup.noTaxes')}</p>
        )}
        {!rows && <Spinner label={tc('labels.loading')} className="py-10" />}
      </Card>
      <p className="text-xs text-slate-500">{t('setup.taxesHint')}</p>
    </div>
  );
}
