'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import {
  ALL_PERMISSIONS,
  type AdminCreateRoleRequest,
  type AdminPermissionGroup,
  type AdminRoleDetail,
  type AdminUpdateRoleRequest,
  type PermissionCode,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import { PermissionGrid } from './permission-grid';
import { useAdminErrorMessage } from './shared';

/** Create (roleId undefined) or edit a role: name, description and permission checklist. */
export function RoleEditor({ roleId }: { roleId?: string }) {
  const t = useT('admin');
  const tc = useT('common');
  const tn = useT('nav');
  const router = useRouter();
  const toast = useToast();
  const { can } = useAuth();
  const errorMessage = useAdminErrorMessage();
  const allowed = can('admin.roles.manage');

  const [groups, setGroups] = useState<AdminPermissionGroup[] | null>(null);
  const [role, setRole] = useState<AdminRoleDetail | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [permissions, setPermissions] = useState<Set<PermissionCode>>(new Set());
  const [nameError, setNameError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    Promise.all([
      api<AdminPermissionGroup[]>('/roles/permissions'),
      roleId ? api<AdminRoleDetail>(`/roles/${roleId}`) : Promise.resolve(null),
    ])
      .then(([g, r]) => {
        setGroups(g);
        if (r) {
          setRole(r);
          setName(r.name);
          setDescription(r.description ?? '');
          setPermissions(new Set(r.isFullAccess ? ALL_PERMISSIONS : r.permissions));
        }
      })
      .catch(() => setLoadError(t('errors.load')));
  }, [allowed, roleId, t]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setNameError(t('validation.required'));
      return;
    }
    setNameError(null);
    setApiError(null);
    setSaving(true);
    try {
      if (role) {
        const body: AdminUpdateRoleRequest = {
          description: description.trim() || null,
          ...(role.isSystem ? {} : { name: name.trim() }),
          ...(role.isFullAccess ? {} : { permissions: [...permissions] }),
        };
        const saved = await api<AdminRoleDetail>(`/roles/${role.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        setRole(saved);
        toast.success(t('roles.toasts.updated'));
      } else {
        const body: AdminCreateRoleRequest = {
          name: name.trim(),
          description: description.trim() || null,
          permissions: [...permissions],
        };
        const saved = await api<AdminRoleDetail>('/roles', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        toast.success(t('roles.toasts.created'));
        router.replace(`/admin/roles/${saved.id}`);
      }
    } catch (err) {
      setApiError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!role) return;
    setDeleting(true);
    try {
      await api<void>(`/roles/${role.id}`, { method: 'DELETE' });
      toast.success(t('roles.toasts.deleted'));
      router.push('/admin/roles');
    } catch (err) {
      toast.error(errorMessage(err));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  const title = role ? role.name : t('roles.form.createTitle');
  const deleteReason = role
    ? role.isSystem
      ? t('roles.systemLocked')
      : role.userCount > 0
        ? t('roles.inUse', { count: role.userCount })
        : null
    : null;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={title}
        subtitle={role ? t('roles.form.editTitle') : t('roles.subtitle')}
        breadcrumbs={[
          { label: t('roles.title'), href: '/admin/roles' },
          { label: title },
        ]}
        actions={
          role &&
          !role.isSystem && (
            <Button
              variant="secondary"
              icon={Trash2}
              disabled={deleteReason !== null}
              onClick={() => setConfirmDelete(true)}
            >
              {t('roles.delete')}
            </Button>
          )
        }
      />

      {!allowed && <Alert tone="warning">{tc('errors.forbidden')}</Alert>}
      {loadError && <Alert tone="error">{loadError}</Alert>}
      {role && deleteReason && !role.isSystem && <Alert tone="info">{deleteReason}</Alert>}

      {allowed && !loadError && (
        <form onSubmit={save} noValidate className="space-y-6">
          {apiError && <Alert tone="error">{apiError}</Alert>}

          <Card>
            <CardHeader title={t('roles.form.details')} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t('roles.form.name')}
                required
                error={nameError}
                hint={role?.isSystem ? t('roles.form.systemNameHint') : undefined}
              >
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={role?.isSystem}
                  maxLength={60}
                />
              </Field>
              <Field label={t('roles.form.description')} className="sm:col-span-2">
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={255}
                  rows={2}
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('grid.title')}
              description={t('grid.hint')}
              actions={
                <span className="text-sm text-slate-600 tabular-nums" dir="ltr">
                  {t('grid.selected', { count: permissions.size, total: ALL_PERMISSIONS.length })}
                </span>
              }
            />
            {role?.isFullAccess && (
              <div className="px-4 pt-4 md:px-5">
                <Alert tone="info">{t('grid.fullAccessNotice')}</Alert>
              </div>
            )}
            {groups ? (
              <PermissionGrid
                groups={groups}
                columns={[
                  {
                    id: role?.id ?? 'new',
                    name: name || t('roles.form.createTitle'),
                    isFullAccess: role?.isFullAccess ?? false,
                  },
                ]}
                value={{ [role?.id ?? 'new']: permissions }}
                onChange={(_id, next) => setPermissions(next)}
                caption={t('grid.title')}
              />
            ) : (
              <div className="space-y-2 p-4">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-8" />
                ))}
              </div>
            )}
          </Card>

          <div className="sticky -bottom-4 z-30 -mx-4 -mb-4 md:-bottom-6 md:-mb-6 lg:-bottom-8 lg:-mb-8 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:-mx-6 lg:-mx-8">
            <Button variant="secondary" href="/admin/roles" disabled={saving}>
              {tc('actions.cancel')}
            </Button>
            <Button type="submit" loading={saving} disabled={!groups}>
              {role ? tc('actions.saveChanges') : t('roles.form.create')}
            </Button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        loading={deleting}
        danger
        title={t('roles.deleteTitle')}
        message={role ? t('roles.deleteMessage', { name: role.name }) : undefined}
        confirmLabel={t('roles.delete')}
      />
    </div>
  );
}
