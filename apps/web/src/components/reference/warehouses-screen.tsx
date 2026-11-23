'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MoreHorizontal, Pencil, Plus, Power, PowerOff, Star, Warehouse } from 'lucide-react';
import type { RefWarehouse, RefWarehouseInput, RefWarehouseUpdate } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useT } from '@/i18n/provider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/field';
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { ConfirmDialog, Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { StatusBadge } from '@/components/ui/status-badge';
import { Tabs } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import type { ErrorRule } from './api-errors';
import { AccessDenied, LoadError, useErrorMessage } from './shared';

const WH_CODE = /^[A-Z0-9_-]{1,20}$/;
type Filter = 'active' | 'inactive' | 'all';
type Dialog = { kind: 'create' } | { kind: 'edit'; warehouse: RefWarehouse } | null;

export function WarehousesScreen() {
  const { can } = useAuth();
  const t = useT('reference');
  const tc = useT('common');
  const tn = useT('nav');
  const f = useFormat();
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const canRead = can('inventory.stock.read');
  const canManage = can('inventory.warehouse.manage');

  const [rows, setRows] = useState<RefWarehouse[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('active');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [confirmOff, setConfirmOff] = useState<RefWarehouse | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rules: ErrorRule[] = useMemo(
    () => [
      { status: 409, match: /code/i, message: t('warehouses.errors.codeTaken') },
      { status: 409, match: /default warehouse cannot/i, message: t('warehouses.errors.deactivateDefault') },
      { status: 409, match: /stock/i, message: t('warehouses.errors.holdsStock') },
      { status: 409, match: /inactive/i, message: t('warehouses.errors.inactiveDefault') },
      { status: 409, match: /same time/i, message: t('warehouses.errors.concurrent') },
    ],
    [t],
  );

  const load = useCallback(() => {
    setLoadError(null);
    api<RefWarehouse[]>('/inventory/warehouses?includeInactive=true')
      .then(setRows)
      .catch((e) => setLoadError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (canRead) load();
  }, [canRead, load]);

  if (!canRead) {
    return <AccessDenied permission="inventory.stock.read" page={tn('items.warehouses.label')} />;
  }

  const all = rows ?? [];
  const counts = {
    active: all.filter((w) => w.isActive).length,
    inactive: all.filter((w) => !w.isActive).length,
    all: all.length,
  };
  const shown = all.filter((w) =>
    filter === 'all' ? true : filter === 'active' ? w.isActive : !w.isActive,
  );

  async function run(w: RefWarehouse, action: () => Promise<unknown>, success: string) {
    setBusyId(w.id);
    try {
      await action();
      toast.success(success);
      load();
      return true;
    } catch (e) {
      toast.error(errorMessage(e, rules));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const setDefault = (w: RefWarehouse) =>
    run(
      w,
      () => api(`/inventory/warehouses/${w.id}/set-default`, { method: 'POST' }),
      t('warehouses.toast.defaultSet', { name: w.name }),
    );
  const setActive = (w: RefWarehouse, isActive: boolean) =>
    run(
      w,
      () =>
        api(`/inventory/warehouses/${w.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive } satisfies RefWarehouseUpdate),
        }),
      t(isActive ? 'warehouses.toast.activated' : 'warehouses.toast.deactivated'),
    );

  const columns: DataTableColumn<RefWarehouse>[] = [
    {
      key: 'code',
      header: t('warehouses.code'),
      cell: (w) => (
        <span dir="ltr" className="font-mono text-sm font-medium text-slate-900">
          {w.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('warehouses.name'),
      cell: (w) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900">{w.name}</span>
          {w.isDefault && (
            <StatusBadge
              status="default"
              tone="info"
              label={
                <span className="inline-flex items-center gap-1">
                  <Star aria-hidden className="size-3 fill-current" />
                  {t('warehouses.default')}
                </span>
              }
            />
          )}
        </div>
      ),
    },
    {
      key: 'address',
      header: t('warehouses.address'),
      className: 'hidden md:table-cell',
      cell: (w) => (
        <span className="line-clamp-2 text-slate-600">{w.address || tc('labels.emptyValue')}</span>
      ),
    },
    {
      key: 'stocked',
      header: t('warehouses.stocked'),
      align: 'end',
      className: 'hidden sm:table-cell',
      cell: (w) => <span className="tabular-nums">{f.number(w.stockedProductCount)}</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      cell: (w) => (
        <StatusBadge
          status={w.isActive ? 'active' : 'inactive'}
          label={t(w.isActive ? 'shared.active' : 'shared.inactive')}
        />
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">{tc('labels.actions')}</span>,
            align: 'end' as const,
            cell: (w: RefWarehouse) => (
              <div className="flex items-center justify-end gap-1">
                {busyId === w.id && (
                  <span className="sr-only" role="status">
                    {tc('labels.loading')}
                  </span>
                )}
                <Menu
                  label={t('shared.rowActions', { name: w.name })}
                  buttonContent={<MoreHorizontal aria-hidden className="size-4" />}
                  buttonClassName="grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 pointer-fine:size-9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  panelClassName="w-56"
                >
                  <MenuItem icon={Pencil} onSelect={() => setDialog({ kind: 'edit', warehouse: w })}>
                    {tc('actions.edit')}
                  </MenuItem>
                  {!w.isDefault && w.isActive && (
                    <MenuItem icon={Star} onSelect={() => setDefault(w)}>
                      {t('warehouses.setDefault')}
                    </MenuItem>
                  )}
                  <MenuSeparator />
                  {w.isActive ? (
                    <MenuItem icon={PowerOff} danger onSelect={() => setConfirmOff(w)}>
                      {t('shared.deactivate')}
                    </MenuItem>
                  ) : (
                    <MenuItem icon={Power} onSelect={() => setActive(w, true)}>
                      {t('shared.activate')}
                    </MenuItem>
                  )}
                </Menu>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        title={t('warehouses.title')}
        subtitle={t('warehouses.subtitle')}
        breadcrumbs={[{ label: tn('items.warehouses.label') }]}
        actions={
          canManage && (
            <Button icon={Plus} onClick={() => setDialog({ kind: 'create' })}>
              {t('warehouses.new')}
            </Button>
          )
        }
      />

      {!canManage && <Alert tone="info">{t('shared.readOnly')}</Alert>}
      {loadError && <LoadError message={loadError} onRetry={load} />}

      <Card>
        <div className="px-4 pt-2">
          <Tabs
            label={t('warehouses.tabsLabel')}
            value={filter}
            onChange={(k) => setFilter(k as Filter)}
            items={[
              { key: 'active', label: t('warehouses.tabActive'), count: counts.active },
              { key: 'inactive', label: t('warehouses.tabInactive'), count: counts.inactive },
              { key: 'all', label: t('warehouses.tabAll'), count: counts.all },
            ]}
          >
            <DataTable
              columns={columns}
              rows={shown}
              rowKey={(w) => w.id}
              loading={rows === null && !loadError}
              caption={t('warehouses.title')}
              className="-mx-4"
              empty={
                <EmptyState
                  icon={Warehouse}
                  module="inventory"
                  title={
                    all.length === 0
                      ? t('warehouses.emptyTitle')
                      : filter === 'inactive'
                        ? t('warehouses.emptyInactive')
                        : t('warehouses.emptyActive')
                  }
                  description={all.length === 0 ? t('warehouses.emptyBody') : undefined}
                  action={
                    all.length === 0 &&
                    canManage && (
                      <Button icon={Plus} onClick={() => setDialog({ kind: 'create' })}>
                        {t('warehouses.new')}
                      </Button>
                    )
                  }
                />
              }
            />
          </Tabs>
        </div>
      </Card>

      {dialog && (
        <WarehouseFormModal
          warehouse={dialog.kind === 'edit' ? dialog.warehouse : undefined}
          onClose={() => setDialog(null)}
          onSubmit={async (input) => {
            try {
              if (dialog.kind === 'edit') {
                const body: RefWarehouseUpdate = {
                  code: input.code,
                  name: input.name,
                  address: input.address ?? null,
                };
                await api(`/inventory/warehouses/${dialog.warehouse.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(body),
                });
                toast.success(t('warehouses.toast.updated'));
              } else {
                await api('/inventory/warehouses', { method: 'POST', body: JSON.stringify(input) });
                toast.success(t('warehouses.toast.created'));
              }
              load();
              return null;
            } catch (e) {
              return errorMessage(e, rules);
            }
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirmOff}
        onClose={() => setConfirmOff(null)}
        onConfirm={async () => {
          if (!confirmOff) return;
          await setActive(confirmOff, false);
          setConfirmOff(null);
        }}
        loading={!!confirmOff && busyId === confirmOff.id}
        danger
        title={confirmOff ? t('warehouses.deactivateTitle', { name: confirmOff.name }) : undefined}
        message={t('warehouses.deactivateBody')}
        confirmLabel={t('shared.deactivate')}
      />
    </div>
  );
}

function WarehouseFormModal({
  warehouse,
  onClose,
  onSubmit,
}: {
  warehouse?: RefWarehouse;
  onClose: () => void;
  onSubmit: (input: RefWarehouseInput) => Promise<string | null>;
}) {
  const t = useT('reference');
  const tc = useT('common');
  const [code, setCode] = useState(warehouse?.code ?? '');
  const [name, setName] = useState(warehouse?.name ?? '');
  const [address, setAddress] = useState(warehouse?.address ?? '');
  const [isDefault, setIsDefault] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedCode = code.trim().toUpperCase();
  const codeError = !WH_CODE.test(normalizedCode) ? t('warehouses.form.codeInvalid') : null;
  const nameError = !name.trim() ? t('warehouses.form.nameRequired') : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (codeError || nameError) return;
    setBusy(true);
    setError(null);
    const err = await onSubmit({
      code: normalizedCode,
      name: name.trim(),
      address: address.trim() || null,
      ...(warehouse ? {} : { isDefault }),
    });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      loading={busy}
      size="lg"
      title={
        warehouse
          ? t('warehouses.form.editTitle', { code: warehouse.code })
          : t('warehouses.form.createTitle')
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="warehouse-form" loading={busy}>
            {warehouse ? tc('actions.save') : tc('actions.create')}
          </Button>
        </>
      }
    >
      <form id="warehouse-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {error && (
          <Alert tone="error" className="sm:col-span-2">
            {error}
          </Alert>
        )}
        <Field
          label={t('warehouses.code')}
          required
          hint={t('warehouses.form.codeHint')}
          error={touched ? codeError : undefined}
        >
          <Input
            dir="ltr"
            autoFocus
            value={code}
            maxLength={20}
            autoCapitalize="characters"
            className="font-mono uppercase"
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Field label={t('warehouses.name')} required error={touched ? nameError : undefined}>
          <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('warehouses.address')} className="sm:col-span-2">
          <Textarea value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        {!warehouse && (
          <Checkbox
            className="sm:col-span-2"
            label={t('warehouses.form.makeDefault')}
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
          />
        )}
      </form>
    </Modal>
  );
}
