'use client';

import { useEffect, useState } from 'react';
import { Eye, History } from 'lucide-react';
import type { AuditLogFilters, AuditLogItem, AuditLogPage } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  type DataTableColumn,
} from '@/components/ui';
import { AuditDetailModal, useAuditLabels } from '@/components/settings/audit-detail';
import { AccessDenied, useErrorText } from '@/components/settings/shared';

interface Filters {
  userId: string;
  entity: string;
  action: string;
  from: string;
  to: string;
}
const EMPTY: Filters = { userId: '', entity: '', action: '', from: '', to: '' };

export default function AuditPage() {
  const { can } = useAuth();
  const t = useT('settings');
  const f = useFormat();
  const labels = useAuditLabels();
  const errorText = useErrorText();
  const allowed = can('admin.audit.read');

  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<AuditLogPage | null>(null);
  const [options, setOptions] = useState<AuditLogFilters>({ users: [], entities: [], actions: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);

  const badRange = Boolean(filters.from && filters.to && filters.to < filters.from);

  useEffect(() => {
    if (!allowed) return;
    api<AuditLogFilters>('/audit-logs/filters')
      .then(setOptions)
      .catch(() => undefined);
  }, [allowed]);

  useEffect(() => {
    if (!allowed || badRange) return;
    let cancelled = false;
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    setLoading(true);
    setError(null);
    api<AuditLogPage>(`/audit-logs?${params}`)
      .then((res) => !cancelled && setData(res))
      .catch((e) => !cancelled && setError(errorText(e, t('common:errors.loadFailed'))))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [allowed, filters, page, pageSize, reload, badRange, errorText, t]);

  if (!allowed) return <AccessDenied permission="admin.audit.read" page={t('audit.title')} />;

  function setFilter(key: keyof Filters, value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  const columns: DataTableColumn<AuditLogItem>[] = [
    {
      key: 'date',
      header: t('audit.date'),
      cell: (r) => <span className="whitespace-nowrap tabular-nums">{f.dateTime(r.createdAt)}</span>,
    },
    {
      key: 'user',
      header: t('audit.user'),
      cell: (r) =>
        r.user ? (
          <span title={r.user.email}>{r.user.fullName}</span>
        ) : (
          <span className="text-slate-500">{t('audit.system')}</span>
        ),
    },
    { key: 'action', header: t('audit.action'), cell: (r) => labels.action(r.action) },
    { key: 'entity', header: t('audit.entity'), cell: (r) => labels.entity(r.entity) },
    {
      key: 'entityId',
      header: t('audit.entityId'),
      className: 'hidden lg:table-cell',
      cell: (r) => (
        <span dir="ltr" className="font-mono text-xs text-slate-500" title={r.entityId ?? undefined}>
          {r.entityId ? (r.entityId.length > 13 ? `${r.entityId.slice(0, 8)}…` : r.entityId) : '—'}
        </span>
      ),
    },
    {
      key: 'details',
      header: <span className="sr-only">{t('audit.details')}</span>,
      align: 'end',
      cell: (r) => (
        <Button
          size="sm"
          variant="ghost"
          icon={Eye}
          aria-label={t('audit.viewDetails', { id: r.id })}
          onClick={(e) => {
            e.stopPropagation();
            setSelected(r);
          }}
        >
          <span className="hidden sm:inline">{t('audit.details')}</span>
        </Button>
      ),
    },
  ];

  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={t('audit.title')}
        subtitle={t('audit.subtitle')}
        breadcrumbs={[{ label: t('audit.title') }]}
      />

      <Card>
        <form
          aria-label={t('audit.filtersLabel')}
          onSubmit={(e) => e.preventDefault()}
          className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] lg:items-end"
        >
          <Field label={t('audit.user')}>
            <Select value={filters.userId} onChange={(e) => setFilter('userId', e.target.value)}>
              <option value="">{t('audit.allUsers')}</option>
              {options.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('audit.entity')}>
            <Select value={filters.entity} onChange={(e) => setFilter('entity', e.target.value)}>
              <option value="">{t('audit.allEntities')}</option>
              {options.entities.map((v) => (
                <option key={v} value={v}>
                  {labels.entity(v)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('audit.action')}>
            <Select value={filters.action} onChange={(e) => setFilter('action', e.target.value)}>
              <option value="">{t('audit.allActions')}</option>
              {options.actions.map((v) => (
                <option key={v} value={v}>
                  {labels.action(v)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('audit.from')}>
            <Input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
          </Field>
          <Field label={t('audit.to')} error={badRange ? t('audit.invalidRange') : null}>
            <Input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
          </Field>
          <Button
            type="button"
            variant="ghost"
            disabled={!filtered}
            onClick={() => {
              setFilters(EMPTY);
              setPage(1);
            }}
          >
            {t('common:actions.reset')}
          </Button>
        </form>
      </Card>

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
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          caption={t('audit.title')}
          onRowClick={setSelected}
          empty={
            <EmptyState
              icon={History}
              module="admin"
              title={t('audit.emptyTitle')}
              description={t('audit.emptyBody')}
            />
          }
        />
        {data && data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </Card>

      {selected && <AuditDetailModal item={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
