'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { Check, ImageIcon, Pencil, Plus, Search, Tags, X } from 'lucide-react';
import type {
  Paginated,
  PriceLine,
  PriceListProductRow,
  PriceListRow,
  SetProductPricesInput,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  Checkbox,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Spinner,
  focusRing,
  useToast,
} from '@/components/ui';
import { useFormat, useT, type TFunction } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ActiveBadge, normaliseDecimal, useErrorText } from '@/components/products/ui';

const PRICE = /^\d{1,14}(\.\d{1,4})?$/;
const PERCENT = /^-?\d{1,4}(\.\d{1,2})?$/;

function describePercent(
  t: TFunction<'products'>,
  percent: (v: string, fromPercent?: boolean) => string,
  p: string,
) {
  const n = Number(p);
  if (!Number.isFinite(n) || n === 0) return t('priceLists.same');
  return n < 0
    ? t('priceLists.below', { percent: percent(String(-n), true) })
    : t('priceLists.above', { percent: percent(String(n), true) });
}

export default function PriceListsPage() {
  const t = useT('products');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const { can } = useAuth();
  const canWrite = can('inventory.product.write');
  const [lists, setLists] = useState<PriceListRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PriceListRow | 'new' | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await api<PriceListRow[]>('/inventory/price-lists?includeInactive=true');
      setLists(rows);
      setSelectedId((id) => id ?? rows.find((r) => r.isActive)?.id ?? rows[0]?.id ?? null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [errorText]);
  useEffect(() => {
    void load();
  }, [load]);

  const selected = lists?.find((l) => l.id === selectedId) ?? null;
  const pct = (v: string, fromPercent?: boolean) => f.percent(v, fromPercent);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: t('priceLists.title') }]}
        title={t('priceLists.title')}
        subtitle={t('priceLists.subtitle')}
        actions={
          canWrite && (
            <Button icon={Plus} onClick={() => setEditing('new')}>
              {t('priceLists.new')}
            </Button>
          )
        }
      />

      {error && <Alert tone="error">{error}</Alert>}

      {editing && (
        <PriceListForm
          list={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={async (row) => {
            setEditing(null);
            setSelectedId(row.id);
            toast.success(t('priceLists.saved'));
            await load();
          }}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside className="space-y-2" aria-label={t('priceLists.title')}>
          {!lists ? (
            <Spinner label={t('common:labels.loading')} className="py-6" />
          ) : lists.length === 0 ? (
            <Card>
              <EmptyState
                module="inventory"
                icon={Tags}
                title={t('priceLists.none')}
                description={canWrite ? t('priceLists.noneHint') : undefined}
              />
            </Card>
          ) : (
            lists.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={l.id === selectedId}
                onClick={() => setSelectedId(l.id)}
                className={clsx(
                  'w-full rounded-xl border bg-white p-4 text-start transition',
                  focusRing,
                  l.id === selectedId
                    ? 'border-primary ring-2 ring-primary/15'
                    : 'border-slate-200 hover:border-slate-300',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={clsx('font-medium', !l.isActive && 'text-slate-500')}>{l.name}</span>
                  {!l.isActive && <ActiveBadge active={false} />}
                </div>
                <p className="mt-1 text-xs text-slate-500">{describePercent(t, pct, l.adjustPercent)}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t('priceLists.fixedCount', { count: l.itemCount })}
                </p>
              </button>
            ))
          )}
        </aside>

        {selected && (
          <PriceEditor
            key={selected.id}
            list={selected}
            canWrite={canWrite}
            onEdit={() => setEditing(selected)}
            onToggle={async () => {
              try {
                await api(`/inventory/price-lists/${selected.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ isActive: !selected.isActive }),
                });
                await load();
              } catch (e) {
                toast.error(errorText(e));
              }
            }}
            onPricesChanged={load}
          />
        )}
      </div>
    </div>
  );
}

// ── Create / edit a list ─────────────────────────────────────────────────────

function PriceListForm({
  list,
  onCancel,
  onSaved,
}: {
  list: PriceListRow | null;
  onCancel: () => void;
  onSaved: (row: PriceListRow) => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [name, setName] = useState(list?.name ?? '');
  const [description, setDescription] = useState(list?.description ?? '');
  const [percent, setPercent] = useState(list ? String(Number(list.adjustPercent)) : '0');
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [percentError, setPercentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const p = normaliseDecimal(percent).replace(/^\+/, '');
    const badName = !name.trim();
    const badPct = !PERCENT.test(p) || Number(p) <= -90 || Number(p) > 1000;
    setNameError(badName ? t('priceLists.errorName') : null);
    setPercentError(badPct ? t('priceLists.errorPercent') : null);
    if (badName || badPct) return;
    setBusy(true);
    try {
      const body = JSON.stringify({ name, description, adjustPercent: p });
      const row = await api<PriceListRow>(
        list ? `/inventory/price-lists/${list.id}` : '/inventory/price-lists',
        { method: list ? 'PATCH' : 'POST', body },
      );
      onSaved(row);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const p = normaliseDecimal(percent);
  return (
    <Card>
      <form onSubmit={save} noValidate>
        <CardBody className="grid gap-4 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-start">
          <Field label={t('fields.name')} required error={nameError}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('priceLists.namePlaceholder')}
              maxLength={60}
              autoFocus
            />
          </Field>
          <Field label={t('fields.description')}>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('priceLists.descriptionPlaceholder')}
              maxLength={300}
            />
          </Field>
          <Field label={t('priceLists.percent')} required error={percentError}>
            <Input
              numeric
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              placeholder="-10"
              dir="ltr"
            />
          </Field>
          <div className="flex gap-2 sm:mt-7">
            <Button variant="secondary" onClick={onCancel}>
              {tc('actions.cancel')}
            </Button>
            <Button type="submit" loading={busy}>
              {list ? tc('actions.save') : tc('actions.create')}
            </Button>
          </div>
          <p className="text-xs text-slate-500 sm:col-span-4">
            {t('priceLists.percentHint')}{' '}
            {describePercent(t, (v, fp) => f.percent(v, fp), PERCENT.test(p) ? p : '0')}
          </p>
          {error && (
            <Alert tone="error" className="sm:col-span-4">
              {error}
            </Alert>
          )}
        </CardBody>
      </form>
    </Card>
  );
}

// ── Prices of one list ───────────────────────────────────────────────────────

function PriceEditor({
  list,
  canWrite,
  onEdit,
  onToggle,
  onPricesChanged,
}: {
  list: PriceListRow;
  canWrite: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onPricesChanged: () => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [onlyFixed, setOnlyFixed] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paginated<PriceListProductRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const PAGE_SIZE = 20;

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (search) params.set('search', search);
    if (onlyFixed) params.set('onlyFixed', 'true');
    setLoading(true);
    api<Paginated<PriceListProductRow>>(`/inventory/price-lists/${list.id}/products?${params}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [list.id, search, onlyFixed, page, errorText]);

  function replaceRow(row: PriceListProductRow) {
    setData((d) =>
      d ? { ...d, items: d.items.map((i) => (i.product.id === row.product.id ? row : i)) } : d,
    );
    onPricesChanged();
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4">
        <div>
          <h2 className="font-semibold text-slate-900">{list.name}</h2>
          <p className="text-sm text-slate-500">
            {list.description ? `${list.description} · ` : ''}
            {describePercent(t, (v, fp) => f.percent(v, fp), list.adjustPercent)}
          </p>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onToggle}>
              {list.isActive ? t('actions.deactivate') : t('actions.activate')}
            </Button>
            <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>
              {tc('actions.edit')}
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-sm">
          <Search
            aria-hidden
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
          />
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('priceLists.search')}
            aria-label={t('priceLists.search')}
            className="ps-9"
          />
        </div>
        <Checkbox
          label={t('priceLists.onlyFixed')}
          checked={onlyFixed}
          onChange={(e) => {
            setOnlyFixed(e.target.checked);
            setPage(1);
          }}
        />
      </div>

      {error && (
        <div className="p-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm" aria-busy={loading || undefined}>
          <caption className="sr-only">{list.name}</caption>
          <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case">
            <tr>
              <th scope="col" className="h-10 px-4 text-start">
                {t('fields.product')}
              </th>
              <th scope="col" className="h-10 px-4 text-start">
                {t('fields.unit')}
              </th>
              <th scope="col" className="h-10 px-4 text-end">
                {t('fields.salePrice')}
              </th>
              <th scope="col" className="h-10 w-60 px-4 text-start">
                {t('priceLists.priceIn', { name: list.name })}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.items.map((row) =>
              row.lines.map((line, i) => (
                <tr key={`${row.product.id}-${line.unit.id}`}>
                  {i === 0 && (
                    <td className="px-4 py-2 align-top" rowSpan={row.lines.length}>
                      <Link
                        href={`/inventory/products/${row.product.id}`}
                        className={clsx('flex items-center gap-3 rounded', focusRing)}
                      >
                        <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded bg-slate-100">
                          {row.product.imageUrl ? (
                            <img src={row.product.imageUrl} alt="" className="size-full object-cover" />
                          ) : (
                            <ImageIcon aria-hidden className="size-4 text-slate-300" />
                          )}
                        </span>
                        <span>
                          <span className="block font-medium text-slate-900 hover:text-mod-inventory-strong">
                            {row.product.name}
                          </span>
                          <span dir="ltr" className="font-mono text-xs text-slate-500">
                            {row.product.sku}
                          </span>
                        </span>
                      </Link>
                    </td>
                  )}
                  <td className="px-4 py-2 text-slate-600">
                    {line.unit.code}
                    {line.factor !== '1' && (
                      <span className="text-xs text-slate-500"> ({f.qty(line.factor)})</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-end text-slate-500 tabular-nums">
                    {f.money(line.standardPrice)}
                  </td>
                  <td className="px-4 py-2">
                    <PriceCell
                      listId={list.id}
                      productId={row.product.id}
                      line={line}
                      canWrite={canWrite}
                      onSaved={replaceRow}
                    />
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
        {!data && loading && <Spinner label={tc('labels.loading')} className="py-10" />}
        {data?.items.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            {onlyFixed ? t('priceLists.noFixed') : tc('labels.noResults')}
          </p>
        )}
      </div>

      {data && data.total > data.pageSize && (
        <Pagination page={page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} />
      )}
    </Card>
  );
}

/** Shows the list price; click to set a fixed price, or reset it to the computed one. */
function PriceCell({
  listId,
  productId,
  line,
  canWrite,
  onSaved,
}: {
  listId: string;
  productId: string;
  line: PriceLine;
  canWrite: boolean;
  onSaved: (row: PriceListProductRow) => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(raw: string | null) {
    const price = raw === null ? null : normaliseDecimal(raw);
    if (price !== null && !PRICE.test(price)) return setError(t('form.errors.price'));
    setBusy(true);
    setError(null);
    try {
      const body: SetProductPricesInput = { prices: [{ unitId: line.unit.id, price }] };
      onSaved(
        await api<PriceListProductRow>(`/inventory/price-lists/${listId}/products/${productId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      );
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <div>
        <div className="flex items-center gap-1">
          <Input
            numeric
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save(value);
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={t('priceLists.priceFor', { unit: line.unit.code })}
            className="w-28"
            invalid={!!error}
            autoFocus
          />
          <Button
            variant="ghost"
            size="icon"
            icon={Check}
            onClick={() => save(value)}
            loading={busy}
            className="text-emerald-700"
            aria-label={tc('actions.save')}
          />
          <Button
            variant="ghost"
            size="icon"
            icon={X}
            onClick={() => setEditing(false)}
            aria-label={tc('actions.cancel')}
          />
        </div>
        {error && (
          <p role="alert" className="mt-1 text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span className={clsx('tabular-nums', line.fixed ? 'font-semibold text-slate-900' : 'text-slate-600')}>
        {f.money(line.price)}
      </span>
      {line.fixed ? (
        <span className="rounded bg-mod-inventory/10 px-1.5 py-0.5 text-[10px] font-medium text-mod-inventory-strong">
          {t('prices.ownPrice')}
        </span>
      ) : (
        <span className="text-[10px] text-slate-500">{t('priceLists.auto')}</span>
      )}
      {canWrite && (
        <span className="ms-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            icon={Pencil}
            onClick={() => {
              setValue(line.price);
              setEditing(true);
            }}
            aria-label={t('priceLists.priceFor', { unit: line.unit.code })}
          />
          {line.fixed && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => save(null)}
              disabled={busy}
              title={t('priceLists.resetHint')}
            >
              {tc('actions.reset')}
            </Button>
          )}
        </span>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
