'use client';

import { Fragment, useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilterX,
  History,
  Loader2,
  SearchX,
} from 'lucide-react';
import type { AuditLogFilters, AuditLogPage, AuditLogRow } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied } from '@/components/page-header';
import {
  AdminPageHeader,
  EmptyState,
  ErrorBanner,
  adminBtnSecondary,
  adminField,
  card,
} from '@/components/admin/ui';

type Filters = { userId: string; entity: string; action: string; from: string; to: string };
const NO_FILTERS: Filters = { userId: '', entity: '', action: '', from: '', to: '' };
const PAGE_SIZE = 50;

/** yyyy-mm-dd (from a date input) → local midnight as an ISO instant. */
function localMidnight(day: string, addDays = 0): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + addDays).toISOString();
}

function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const QUICK_RANGES = [
  { label: 'Today', days: 0 },
  { label: 'Last 7 days', days: 6 },
  { label: 'Last 30 days', days: 29 },
] as const;

export default function AuditLogPage() {
  const { can } = useAuth();
  const canRead = can('admin.audit.read');

  const [options, setOptions] = useState<AuditLogFilters | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [entityId, setEntityId] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditLogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  // Other screens can link here with ?entity=Product&entityId=<id>.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const entity = q.get('entity') ?? '';
    const id = q.get('entityId') ?? '';
    if (entity || id) {
      setFilters((f) => ({ ...f, entity }));
      setEntityId(id);
    }
  }, []);

  useEffect(() => {
    if (!canRead) return;
    api<AuditLogFilters>('/audit-logs/filters')
      .then(setOptions)
      .catch(() => setOptions({ entities: [], actions: [], users: [] }));
  }, [canRead]);

  useEffect(() => {
    if (!canRead) return;
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (filters.userId) qs.set('userId', filters.userId);
    if (filters.entity) qs.set('entity', filters.entity);
    if (filters.action) qs.set('action', filters.action);
    if (entityId) qs.set('entityId', entityId);
    if (filters.from) qs.set('from', localMidnight(filters.from));
    if (filters.to) qs.set('to', localMidnight(filters.to, 1));
    api<AuditLogPage>(`/audit-logs?${qs}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [canRead, filters, entityId, page]);

  if (!canRead) return <AccessDenied permission="admin.audit.read" what="the audit log" />;

  const update = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
    setOpen(new Set());
  };
  const active = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS) || !!entityId;
  const rangeError = filters.from && filters.to && filters.from > filters.to;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const today = isoDay(new Date());

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <AdminPageHeader
        icon={History}
        crumb="Audit log"
        title="Audit log"
        description="Who changed what, and when — every create, update and status change"
      />

      <div className={clsx(card, 'animate-fade-up')}>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <FilterSelect
            label="User"
            value={filters.userId}
            onChange={(v) => update({ userId: v })}
            all="All users"
            options={(options?.users ?? []).map((u) => ({ value: u.id, label: u.fullName }))}
          />
          <FilterSelect
            label="Entity"
            value={filters.entity}
            onChange={(v) => {
              update({ entity: v });
              setEntityId('');
            }}
            all="All entities"
            options={withCurrent(options?.entities ?? [], filters.entity).map((e) => ({
              value: e,
              label: splitCamel(e),
            }))}
          />
          <FilterSelect
            label="Action"
            value={filters.action}
            onChange={(v) => update({ action: v })}
            all="All actions"
            options={(options?.actions ?? []).map((a) => ({ value: a, label: a }))}
          />
          <label className="text-xs font-medium text-slate-500">
            From
            <input
              type="date"
              value={filters.from}
              max={filters.to || today}
              onChange={(e) => update({ from: e.target.value })}
              className={clsx(adminField, 'mt-1 block py-1.5')}
            />
          </label>
          <label className="text-xs font-medium text-slate-500">
            To
            <input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              max={today}
              onChange={(e) => update({ to: e.target.value })}
              className={clsx(adminField, 'mt-1 block py-1.5', rangeError && 'border-red-400')}
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_RANGES.map((r) => {
              const from = isoDay(new Date(Date.now() - r.days * 86_400_000));
              const selected = filters.from === from && filters.to === today;
              return (
                <button
                  key={r.label}
                  onClick={() => update({ from, to: today })}
                  className={clsx(
                    'rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition active:scale-95',
                    selected
                      ? 'bg-slate-800 text-white ring-slate-800'
                      : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 hover:ring-slate-300',
                  )}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          {active && (
            <button
              onClick={() => {
                update(NO_FILTERS);
                setEntityId('');
              }}
              className={clsx(adminBtnSecondary, 'animate-fade-up py-1.5')}
            >
              <FilterX className="size-4" /> Clear
            </button>
          )}
          {loading && <Loader2 className="mb-2 size-4 animate-spin text-slate-400" />}
        </div>

        {entityId && (
          <div className="animate-fade-up flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
            Showing one record:{' '}
            <code className="rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200">{entityId}</code>
            <button onClick={() => setEntityId('')} className="text-blue-600 hover:underline">
              show all
            </button>
          </div>
        )}

        {rangeError ? (
          <div className="p-4">
            <ErrorBanner message="The start date is after the end date." />
          </div>
        ) : error ? (
          <div className="p-4">
            <ErrorBanner message={error} />
          </div>
        ) : data && data.items.length === 0 && !loading ? (
          active ? (
            <EmptyState icon={SearchX} title="Nothing matches these filters">
              Try a wider date range or clear a filter.
            </EmptyState>
          ) : (
            <EmptyState icon={History} title="The audit log is empty">
              Changes to products, settings and documents will appear here as people work.
            </EmptyState>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="w-8 px-2 py-2.5" />
                  <th className="px-4 py-2.5">When</th>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="hidden px-4 py-2.5 lg:table-cell">Changes</th>
                </tr>
              </thead>
              <tbody className={clsx('divide-y divide-slate-100', loading && 'opacity-60')}>
                {data?.items.map((r, i) => {
                  const isOpen = open.has(r.id);
                  return (
                    <Fragment key={r.id}>
                      <tr
                        onClick={() => toggle(r.id)}
                        aria-expanded={isOpen}
                        style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}
                        className={clsx(
                          'animate-fade-up cursor-pointer transition-colors',
                          isOpen ? 'bg-slate-50' : 'hover:bg-slate-50/70',
                        )}
                      >
                        <td className="px-2 py-2.5 text-slate-400">
                          <ChevronDown
                            className={clsx('size-4 transition-transform', !isOpen && '-rotate-90')}
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 tabular-nums">
                          {new Date(r.createdAt).toLocaleString(undefined, {
                            dateStyle: 'short',
                            timeStyle: 'medium',
                          })}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {r.user ? (
                            <span className="flex items-center gap-2">
                              <Avatar name={r.user.fullName} />
                              <span className="text-slate-800">{r.user.fullName}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">System</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <ActionBadge action={r.action} />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="font-medium text-slate-800">{splitCamel(r.entity)}</span>
                          {r.entityId && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setFilters((f) => ({ ...f, entity: r.entity }));
                                setEntityId(r.entityId!);
                                setPage(1);
                              }}
                              title="Show the history of this record"
                              className="ml-2 rounded font-mono text-xs text-slate-400 hover:text-blue-600 hover:underline"
                            >
                              {r.entityId.length > 12 ? `${r.entityId.slice(0, 8)}…` : r.entityId}
                            </button>
                          )}
                        </td>
                        <td className="hidden px-4 py-2.5 text-slate-500 lg:table-cell">
                          {/* A table cell ignores max-width; the inner block truncates. */}
                          <div className="max-w-[16rem] truncate xl:max-w-sm" title={summarize(r)}>
                            {summarize(r)}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/60">
                          <td />
                          <td colSpan={5} className="px-4 pt-1 pb-4">
                            <Diff row={r} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 && !rangeError && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-sm text-slate-500">
            <span>
              {data.total.toLocaleString()} entr{data.total > 1 ? 'ies' : 'y'}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={page <= 1}
                aria-label="Previous page"
                className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="px-2 tabular-nums">
                Page {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page >= totalPages}
                aria-label="Next page"
                className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  all,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  all: string;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="text-xs font-medium text-slate-500">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={clsx(adminField, 'mt-1 block max-w-[12rem] py-1.5')}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function withCurrent(list: string[], current: string) {
  return current && !list.includes(current) ? [current, ...list] : list;
}

/** "CompanySettings" → "Company settings" */
function splitCamel(s: string) {
  const words = s.replace(/([a-z])([A-Z])/g, '$1 $2').split(' ');
  return [words[0], ...words.slice(1).map((w) => w.toLowerCase())].join(' ');
}

const AVATAR_COLORS = [
  'from-sky-400 to-blue-600',
  'from-emerald-400 to-teal-600',
  'from-amber-400 to-orange-600',
  'from-violet-400 to-purple-600',
  'from-pink-400 to-rose-600',
];

function Avatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const color =
    AVATAR_COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span
      className={clsx(
        'grid size-6 shrink-0 place-items-center rounded-full bg-gradient-to-br text-[10px] font-semibold text-white shadow-sm',
        color,
      )}
      aria-hidden
    >
      {initials}
    </span>
  );
}

function ActionBadge({ action }: { action: string }) {
  const a = action.toLowerCase();
  const tone =
    a === 'create' || a === 'import' || (a.includes('activate') && !a.includes('deactivate'))
      ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
      : a.includes('delete') || a.includes('deactivate') || a.includes('cancel')
        ? 'bg-red-50 text-red-700 ring-red-600/20'
        : a === 'update' || a.startsWith('bulk')
          ? 'bg-sky-50 text-sky-700 ring-sky-600/20'
          : 'bg-violet-50 text-violet-700 ring-violet-600/20';
  return (
    <span
      className={clsx(
        'inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1',
        tone,
      )}
    >
      {action}
    </span>
  );
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
const show = (v: unknown) =>
  v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);

/** Keys of before/after, with whether each one changed. */
function fields(r: AuditLogRow) {
  const before = asObj(r.before);
  const after = asObj(r.after);
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys.map((k) => ({
    key: k,
    before: before?.[k],
    after: after?.[k],
    changed: JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]),
  }));
}

function summarize(r: AuditLogRow): string {
  if (r.before == null && r.after != null) return 'Created';
  if (r.after == null && r.before != null) return 'Removed';
  const changed = fields(r).filter((f) => f.changed);
  if (!changed.length) return '—';
  const parts = changed.slice(0, 2).map((f) => `${f.key}: ${show(f.before)} → ${show(f.after)}`);
  return parts.join(' · ') + (changed.length > 2 ? ` · +${changed.length - 2} more` : '');
}

function Diff({ row }: { row: AuditLogRow }) {
  const list = fields(row);
  const isCreate = row.before == null;
  const isDelete = row.after == null;
  if (!list.length) {
    return <p className="text-sm text-slate-500">No details were recorded for this change.</p>;
  }
  return (
    <div className="animate-fade-up overflow-hidden rounded-lg bg-white ring-1 ring-slate-200">
      <table className="w-full text-xs">
        <thead className="bg-slate-50 text-left text-slate-500">
          <tr>
            <th className="px-3 py-1.5 font-medium">Field</th>
            {!isCreate && <th className="px-3 py-1.5 font-medium">Before</th>}
            {!isDelete && <th className="px-3 py-1.5 font-medium">After</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {list.map((f) => (
            <tr key={f.key} className={clsx(!f.changed && 'text-slate-400')}>
              <td className="px-3 py-1.5 font-medium text-slate-600">{f.key}</td>
              {!isCreate && (
                <td
                  className={clsx(
                    'px-3 py-1.5 font-mono break-all whitespace-pre-wrap',
                    f.changed &&
                      !isDelete &&
                      'bg-red-50/70 text-red-800 line-through decoration-red-300',
                  )}
                >
                  {show(f.before)}
                </td>
              )}
              {!isDelete && (
                <td
                  className={clsx(
                    'px-3 py-1.5 font-mono break-all whitespace-pre-wrap',
                    f.changed && !isCreate && 'bg-emerald-50/70 text-emerald-800',
                  )}
                >
                  {show(f.after)}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
