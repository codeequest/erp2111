'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Grid3x3, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { ALL_PERMISSIONS, type AdminRoleListItem } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PageHeader,
  Tooltip,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { focusRing } from '@/components/ui/utils';
import { useAdminErrorMessage } from '@/components/admin/shared';

export default function AdminRolesPage() {
  const t = useT('admin');
  const tc = useT('common');
  const tn = useT('nav');
  const toast = useToast();
  const { can } = useAuth();
  const errorMessage = useAdminErrorMessage();
  const allowed = can('admin.roles.manage');

  const [roles, setRoles] = useState<AdminRoleListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [deleting, setDeleting] = useState<AdminRoleListItem | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    api<AdminRoleListItem[]>('/roles')
      .then((r) => {
        setRoles(r);
        setError(null);
      })
      .catch(() => setError(t('errors.load')));
  }, [allowed, reloadKey, t]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api<void>(`/roles/${deleting.id}`, { method: 'DELETE' });
      toast.success(t('roles.toasts.deleted'));
      setDeleting(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const columns: DataTableColumn<AdminRoleListItem>[] = [
    {
      key: 'name',
      header: t('roles.columns.name'),
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/roles/${r.id}`}
            className={`rounded font-medium text-slate-900 hover:text-primary hover:underline ${focusRing}`}
          >
            {r.name}
          </Link>
          {r.isSystem && (
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-medium text-white">
              {t('roles.system')}
            </span>
          )}
          {r.isFullAccess && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 ring-inset">
              {t('roles.fullAccess')}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'description',
      header: t('roles.columns.description'),
      className: 'hidden md:table-cell',
      cell: (r) => <span className="text-slate-600">{r.description ?? tc('labels.emptyValue')}</span>,
    },
    {
      key: 'users',
      header: t('roles.columns.users'),
      align: 'end',
      cell: (r) => <span className="tabular-nums">{r.userCount}</span>,
    },
    {
      key: 'permissions',
      header: t('roles.columns.permissions'),
      align: 'end',
      cell: (r) => (
        <span className="text-slate-700 tabular-nums" dir="ltr">
          {r.permissionCount} / {ALL_PERMISSIONS.length}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('roles.columns.actions')}</span>,
      align: 'end',
      width: '7rem',
      cell: (r) => {
        const reason = r.isSystem
          ? t('roles.systemLocked')
          : r.userCount > 0
            ? t('roles.inUse', { count: r.userCount })
            : null;
        const del = (
          <Button
            variant="ghost"
            size="icon"
            icon={Trash2}
            aria-label={`${t('roles.delete')} ${r.name}`}
            disabled={reason !== null}
            onClick={() => setDeleting(r)}
          />
        );
        return (
          <div className="flex justify-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              icon={Pencil}
              href={`/admin/roles/${r.id}`}
              aria-label={`${t('roles.edit')} ${r.name}`}
            />
            {reason ? (
              <Tooltip content={reason}>
                <span tabIndex={0} className={`rounded-lg ${focusRing}`} aria-label={reason}>
                  {del}
                </span>
              </Tooltip>
            ) : (
              del
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={t('roles.title')}
        subtitle={roles ? t('roles.count', { count: roles.length }) : t('roles.subtitle')}
        actions={
          allowed && (
            <>
              <Button variant="secondary" icon={Grid3x3} href="/admin/roles/matrix">
                {t('roles.matrix')}
              </Button>
              <Button icon={Plus} href="/admin/roles/new">
                {t('roles.new')}
              </Button>
            </>
          )
        }
      />

      {!allowed ? (
        <Alert tone="warning">{tc('errors.forbidden')}</Alert>
      ) : (
        <>
          {error && (
            <Alert
              tone="error"
              action={
                <Button size="sm" variant="secondary" onClick={reload}>
                  {tc('actions.retry')}
                </Button>
              }
            >
              {error}
            </Alert>
          )}
          <Card>
            <DataTable
              columns={columns}
              rows={roles ?? []}
              rowKey={(r) => r.id}
              loading={!roles && !error}
              caption={t('roles.title')}
              empty={<EmptyState icon={KeyRound} module="admin" title={t('roles.empty')} />}
            />
          </Card>
        </>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={busy}
        danger
        title={t('roles.deleteTitle')}
        message={deleting ? t('roles.deleteMessage', { name: deleting.name }) : undefined}
        confirmLabel={t('roles.delete')}
      />
    </div>
  );
}
