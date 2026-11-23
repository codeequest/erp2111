'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_PERMISSIONS,
  type AdminPermissionGroup,
  type AdminRoleDetail,
  type AdminRoleListItem,
  type PermissionCode,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import { Alert, Button, Card, PageHeader, Skeleton, useToast } from '@/components/ui';
import { PermissionGrid } from '@/components/admin/permission-grid';
import { useAdminErrorMessage } from '@/components/admin/shared';

type PermMap = Record<string, Set<PermissionCode>>;

function sameSet(a: Set<string> | undefined, b: Set<string> | undefined) {
  if (!a || !b || a.size !== b.size) return a === b;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/** Every role × every permission; changed roles are saved together. */
export default function RolesMatrixPage() {
  const t = useT('admin');
  const tc = useT('common');
  const tn = useT('nav');
  const toast = useToast();
  const { can } = useAuth();
  const errorMessage = useAdminErrorMessage();
  const allowed = can('admin.roles.manage');

  const [groups, setGroups] = useState<AdminPermissionGroup[] | null>(null);
  const [roles, setRoles] = useState<AdminRoleDetail[] | null>(null);
  const [saved, setSaved] = useState<PermMap>({});
  const [value, setValue] = useState<PermMap>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [g, list] = await Promise.all([
        api<AdminPermissionGroup[]>('/roles/permissions'),
        api<AdminRoleListItem[]>('/roles'),
      ]);
      const details = await Promise.all(list.map((r) => api<AdminRoleDetail>(`/roles/${r.id}`)));
      const map: PermMap = {};
      for (const r of details) map[r.id] = new Set(r.isFullAccess ? ALL_PERMISSIONS : r.permissions);
      setGroups(g);
      setRoles(details);
      setSaved(map);
      setValue(map);
      setError(null);
    } catch {
      setError(t('errors.load'));
    }
  }, [t]);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  const dirty = useMemo(
    () => new Set(Object.keys(value).filter((id) => !sameSet(value[id], saved[id]))),
    [value, saved],
  );

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (dirty.size === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty.size]);

  async function save() {
    if (!roles) return;
    setSaving(true);
    let done = 0;
    try {
      for (const role of roles.filter((r) => dirty.has(r.id) && !r.isFullAccess)) {
        await api<AdminRoleDetail>(`/roles/${role.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ permissions: [...value[role.id]] }),
        });
        done += 1;
        setSaved((prev) => ({ ...prev, [role.id]: new Set(value[role.id]) }));
      }
      toast.success(t('roles.toasts.matrixSaved'), t('roles.toasts.matrixSavedDesc', { count: done }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={t('grid.matrixTitle')}
        subtitle={t('grid.matrixSubtitle')}
        breadcrumbs={[
          { label: t('roles.title'), href: '/admin/roles' },
          { label: t('grid.matrixTitle') },
        ]}
      />

      {!allowed && <Alert tone="warning">{tc('errors.forbidden')}</Alert>}
      {error && (
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="secondary" onClick={() => void load()}>
              {tc('actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      {allowed && !error && (
        <>
          <Alert tone="info">{t('grid.fullAccessNotice')}</Alert>
          <Card className="overflow-hidden">
            {groups && roles ? (
              <PermissionGrid
                groups={groups}
                columns={roles.map((r) => ({ id: r.id, name: r.name, isFullAccess: r.isFullAccess }))}
                value={value}
                onChange={(id, next) => setValue((prev) => ({ ...prev, [id]: next }))}
                dirty={dirty}
                caption={t('grid.matrixTitle')}
              />
            ) : (
              <div className="space-y-2 p-4">
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="h-8" />
                ))}
              </div>
            )}
          </Card>

          <div className="sticky -bottom-4 z-30 -mx-4 -mb-4 md:-bottom-6 md:-mb-6 lg:-bottom-8 lg:-mb-8 flex flex-col gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between md:-mx-6 lg:-mx-8">
            <p className="text-sm text-slate-600" role="status">
              {dirty.size > 0 ? t('grid.unsaved', { count: dirty.size }) : t('grid.noChanges')}
            </p>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={dirty.size === 0 || saving}
                onClick={() => setValue(saved)}
              >
                {t('grid.discard')}
              </Button>
              <Button onClick={save} loading={saving} disabled={dirty.size === 0}>
                {t('grid.save')}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
