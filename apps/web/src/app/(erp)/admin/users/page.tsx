'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, MoreHorizontal, Pencil, Plus, Search, UserCheck, UserCog, UserX } from 'lucide-react';
import type {
  AdminRoleOption,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserStatusFilter,
  Paginated,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { UserFormModal } from '@/components/admin/user-form-modal';
import { ResetPasswordModal } from '@/components/admin/reset-password-modal';
import { useAdminErrorMessage } from '@/components/admin/shared';

type StatusAction = { user: AdminUserListItem; to: 'activate' | 'deactivate' };

export default function AdminUsersPage() {
  const t = useT('admin');
  const tc = useT('common');
  const tn = useT('nav');
  const f = useFormat();
  const toast = useToast();
  const { user: me, can } = useAuth();
  const errorMessage = useAdminErrorMessage();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AdminUserStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<Paginated<AdminUserListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [roles, setRoles] = useState<AdminRoleOption[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUserDetail | null>(null);
  const [resetting, setResetting] = useState<AdminUserListItem | null>(null);
  const [statusAction, setStatusAction] = useState<StatusAction | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);

  const allowed = can('admin.users.manage');

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    if (!allowed) return;
    api<AdminRoleOption[]>('/users/role-options')
      .then(setRoles)
      .catch(() => setRoles([]));
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
    if (search) params.set('search', search);
    setLoading(true);
    api<Paginated<AdminUserListItem>>(`/users?${params}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch(() => !cancelled && setError(t('errors.load')))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [allowed, search, status, page, pageSize, reloadKey, t]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  async function openEdit(row: AdminUserListItem) {
    try {
      setEditing(await api<AdminUserDetail>(`/users/${row.id}`));
      setFormOpen(true);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function confirmStatus() {
    if (!statusAction) return;
    setStatusBusy(true);
    try {
      await api<AdminUserDetail>(`/users/${statusAction.user.id}/${statusAction.to}`, {
        method: 'POST',
      });
      toast.success(
        statusAction.to === 'deactivate' ? t('users.toasts.deactivated') : t('users.toasts.activated'),
      );
      setStatusAction(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setStatusBusy(false);
    }
  }

  const columns: DataTableColumn<AdminUserListItem>[] = [
    {
      key: 'name',
      header: t('users.columns.name'),
      cell: (u) => (
        <div className="min-w-0">
          <span className="font-medium text-slate-900">{u.fullName}</span>
          {u.id === me?.id && (
            <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {t('users.you')}
            </span>
          )}
          <span dir="ltr" className="block truncate text-xs text-slate-500 md:hidden">
            {u.email}
          </span>
        </div>
      ),
    },
    {
      key: 'email',
      header: t('users.columns.email'),
      className: 'hidden md:table-cell',
      cell: (u) => (
        <span dir="ltr" className="text-slate-700">
          {u.email}
        </span>
      ),
    },
    {
      key: 'roles',
      header: t('users.columns.roles'),
      cell: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <span
              key={r.id}
              className={
                r.isSystem
                  ? 'rounded-full bg-slate-800 px-2 py-0.5 text-xs font-medium text-white'
                  : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700'
              }
            >
              {r.name}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('users.columns.status'),
      cell: (u) => <StatusBadge status={u.isActive ? 'active' : 'inactive'} />,
    },
    {
      key: 'lastLogin',
      header: t('users.columns.lastLogin'),
      className: 'hidden lg:table-cell',
      cell: (u) => (
        <span className="text-slate-600 tabular-nums">
          {u.lastLoginAt ? f.dateTime(u.lastLoginAt) : t('users.never')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('users.columns.actions')}</span>,
      align: 'end',
      width: '4rem',
      cell: (u) => (
        <Menu
          label={t('users.rowActions', { name: u.fullName })}
          buttonContent={<MoreHorizontal aria-hidden className="size-4" />}
          buttonClassName="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 pointer-fine:size-9"
        >
          <MenuItem icon={Pencil} onSelect={() => openEdit(u)}>
            {t('users.actions.edit')}
          </MenuItem>
          <MenuItem icon={KeyRound} onSelect={() => setResetting(u)}>
            {t('users.actions.resetPassword')}
          </MenuItem>
          {u.id !== me?.id && (
            <>
              <MenuSeparator />
              {u.isActive ? (
                <MenuItem
                  icon={UserX}
                  danger
                  onSelect={() => setStatusAction({ user: u, to: 'deactivate' })}
                >
                  {t('users.actions.deactivate')}
                </MenuItem>
              ) : (
                <MenuItem
                  icon={UserCheck}
                  onSelect={() => setStatusAction({ user: u, to: 'activate' })}
                >
                  {t('users.actions.activate')}
                </MenuItem>
              )}
            </>
          )}
        </Menu>
      ),
    },
  ];

  const filtered = Boolean(search) || status !== 'all';

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={t('users.title')}
        subtitle={data ? t('users.count', { count: data.total }) : t('users.subtitle')}
        actions={
          allowed && (
            <Button icon={Plus} onClick={openCreate}>
              {t('users.new')}
            </Button>
          )
        }
      />

      {!allowed ? (
        <Alert tone="warning">{tc('errors.forbidden')}</Alert>
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-4 md:flex-row md:items-end">
            <Field label={t('users.searchLabel')} className="md:max-w-xs md:flex-1">
              <div className="relative">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                />
                <Input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('users.searchPlaceholder')}
                  className="ps-9"
                />
              </div>
            </Field>
            <Field label={t('users.statusLabel')} className="md:w-48">
              <Select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as AdminUserStatusFilter);
                  setPage(1);
                }}
              >
                <option value="all">{t('users.status.all')}</option>
                <option value="active">{t('users.status.active')}</option>
                <option value="inactive">{t('users.status.inactive')}</option>
              </Select>
            </Field>
            {filtered && (
              <Button
                variant="ghost"
                onClick={() => {
                  setSearchInput('');
                  setStatus('all');
                  setPage(1);
                }}
              >
                {tc('actions.reset')}
              </Button>
            )}
          </Card>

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
              rows={data?.items ?? []}
              rowKey={(u) => u.id}
              loading={loading && !data}
              caption={t('users.title')}
              empty={
                <EmptyState
                  icon={UserCog}
                  module="admin"
                  title={filtered ? t('users.emptyFiltered') : t('users.empty')}
                />
              }
            />
            {data && data.total > 0 && (
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            )}
          </Card>
        </>
      )}

      <UserFormModal
        open={formOpen}
        user={editing}
        roles={roles}
        onClose={() => setFormOpen(false)}
        onSaved={(saved, created, welcomeEmail) => {
          setFormOpen(false);
          if (!created) toast.success(t('users.toasts.updated'));
          else if (welcomeEmail === 'sent')
            toast.success(t('users.toasts.created'), t('users.toasts.emailSent', { email: saved.email }));
          else if (welcomeEmail === 'failed')
            toast.show({
              tone: 'warning',
              title: t('users.toasts.emailFailed'),
              description: t('users.toasts.emailFailedDesc'),
              duration: 0,
            });
          else if (welcomeEmail === 'not_configured')
            toast.show({
              tone: 'warning',
              title: t('users.toasts.emailOff'),
              description: t('users.toasts.emailOffDesc'),
              duration: 8000,
            });
          else toast.success(t('users.toasts.created'));
          reload();
        }}
      />

      <ResetPasswordModal
        user={resetting}
        onClose={() => setResetting(null)}
        onDone={() => {
          setResetting(null);
          toast.success(t('users.toasts.passwordReset'), t('users.toasts.passwordResetDesc'));
        }}
      />

      <ConfirmDialog
        open={statusAction !== null}
        onClose={() => setStatusAction(null)}
        onConfirm={confirmStatus}
        loading={statusBusy}
        danger={statusAction?.to === 'deactivate'}
        title={
          statusAction?.to === 'deactivate' ? t('users.deactivate.title') : t('users.activate.title')
        }
        message={
          statusAction &&
          (statusAction.to === 'deactivate'
            ? t('users.deactivate.message', { name: statusAction.user.fullName })
            : t('users.activate.message', { name: statusAction.user.fullName }))
        }
        confirmLabel={
          statusAction?.to === 'deactivate'
            ? t('users.deactivate.confirm')
            : t('users.activate.confirm')
        }
      />
    </div>
  );
}
