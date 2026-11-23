'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Calculator, Pencil, Plus, Ruler, Trash2 } from 'lucide-react';
import type {
  RefConvertResult,
  RefUnitConversion,
  RefUnitConversionInput,
  UnitInput,
  UnitRow,
} from '@erp/shared';
import { api, ApiRequestError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat, useT } from '@/i18n/provider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, Input, Select } from '@/components/ui/field';
import { ConfirmDialog, Modal } from '@/components/ui/modal';
import { PageHeader } from '@/components/ui/page-header';
import { useToast } from '@/components/ui/toast';
import type { ErrorRule } from './api-errors';
import { AccessDenied, LoadError, useErrorMessage } from './shared';

const UNIT_CODE = /^[A-Z0-9_-]{1,10}$/;
const FACTOR = /^\d{1,12}(\.\d{1,6})?$/;
const QTY = /^-?\d{1,14}(\.\d{1,6})?$/;

/** Accepts "12,5" as well as "12.5". */
const normalizeDecimal = (v: string) => v.trim().replace(',', '.');
const isPositiveFactor = (v: string) => FACTOR.test(v) && Number(v) > 0;

type UnitDialog = { kind: 'create' } | { kind: 'edit'; unit: UnitRow } | null;
type ConvDialog = { kind: 'create' } | { kind: 'edit'; conv: RefUnitConversion } | null;

export function UnitsScreen() {
  const { can } = useAuth();
  const t = useT('reference');
  const tc = useT('common');
  const tn = useT('nav');
  const f = useFormat();
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const canRead = can('inventory.product.read');
  const canWrite = can('inventory.product.write');

  const [units, setUnits] = useState<UnitRow[] | null>(null);
  const [convs, setConvs] = useState<RefUnitConversion[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unitDialog, setUnitDialog] = useState<UnitDialog>(null);
  const [convDialog, setConvDialog] = useState<ConvDialog>(null);
  const [deleteUnit, setDeleteUnit] = useState<UnitRow | null>(null);
  const [deleteConv, setDeleteConv] = useState<RefUnitConversion | null>(null);
  const [deleting, setDeleting] = useState(false);

  const unitRules: ErrorRule[] = useMemo(
    () => [
      { status: 409, match: /already exists/i, message: t('units.errors.codeTaken') },
      { status: 409, message: t('units.errors.inUse') },
    ],
    [t],
  );
  const convRules: ErrorRule[] = useMemo(
    () => [
      { status: 400, match: /itself/i, message: t('conversions.errors.sameUnit') },
      { status: 400, match: /factor/i, message: t('conversions.errors.factor') },
      { status: 409, match: /inverse/i, message: t('conversions.errors.inverseDuplicate') },
      { status: 409, message: t('conversions.errors.duplicate') },
    ],
    [t],
  );

  const load = useCallback(() => {
    setLoadError(null);
    Promise.all([
      api<UnitRow[]>('/inventory/units'),
      api<RefUnitConversion[]>('/inventory/unit-conversions'),
    ])
      .then(([u, c]) => {
        setUnits(u);
        setConvs(c);
      })
      .catch((e) => setLoadError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (canRead) load();
  }, [canRead, load]);

  if (!canRead) {
    return <AccessDenied permission="inventory.product.read" page={tn('items.units.label')} />;
  }

  const equation = (c: RefUnitConversion) =>
    t('conversions.equation', {
      from: c.fromUnit.code,
      factor: f.number(c.factor, { maximumFractionDigits: 6 }),
      to: c.toUnit.code,
    });

  const unitColumns: DataTableColumn<UnitRow>[] = [
    {
      key: 'code',
      header: t('units.code'),
      cell: (u) => (
        <span dir="ltr" className="font-mono text-sm font-medium text-slate-900">
          {u.code}
        </span>
      ),
    },
    { key: 'name', header: t('units.name'), cell: (u) => u.name },
    {
      key: 'usage',
      header: t('units.usage'),
      align: 'end',
      cell: (u) => <span className="tabular-nums">{f.number(u.productCount)}</span>,
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">{tc('labels.actions')}</span>,
            align: 'end' as const,
            cell: (u: UnitRow) => (
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  icon={Pencil}
                  aria-label={`${tc('actions.edit')} ${u.code}`}
                  onClick={() => setUnitDialog({ kind: 'edit', unit: u })}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  icon={Trash2}
                  aria-label={`${tc('actions.delete')} ${u.code}`}
                  onClick={() => setDeleteUnit(u)}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  const convColumns: DataTableColumn<RefUnitConversion>[] = [
    {
      key: 'rule',
      header: t('conversions.rule'),
      cell: (c) => (
        <span dir="ltr" className="font-medium whitespace-nowrap text-slate-900 tabular-nums">
          {equation(c)}
        </span>
      ),
    },
    {
      key: 'names',
      header: `${t('conversions.from')} → ${t('conversions.to')}`,
      className: 'hidden md:table-cell',
      cell: (c) => (
        <span className="text-slate-600">
          {c.fromUnit.name} <ArrowLeftRight aria-hidden className="inline size-3.5" /> {c.toUnit.name}
        </span>
      ),
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: <span className="sr-only">{tc('labels.actions')}</span>,
            align: 'end' as const,
            cell: (c: RefUnitConversion) => (
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  icon={Pencil}
                  aria-label={`${tc('actions.edit')} ${equation(c)}`}
                  onClick={() => setConvDialog({ kind: 'edit', conv: c })}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  icon={Trash2}
                  aria-label={`${tc('actions.delete')} ${equation(c)}`}
                  onClick={() => setDeleteConv(c)}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  const loading = units === null && !loadError;
  const enoughUnits = (units?.length ?? 0) >= 2;

  async function confirmDelete() {
    setDeleting(true);
    try {
      if (deleteUnit) {
        await api(`/inventory/units/${deleteUnit.id}`, { method: 'DELETE' });
        toast.success(t('units.toast.deleted'));
        setDeleteUnit(null);
      } else if (deleteConv) {
        await api(`/inventory/unit-conversions/${deleteConv.id}`, { method: 'DELETE' });
        toast.success(t('conversions.toast.deleted'));
        setDeleteConv(null);
      }
      load();
    } catch (e) {
      toast.error(errorMessage(e, deleteUnit ? unitRules : convRules));
      setDeleteUnit(null);
      setDeleteConv(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="inventory"
        title={t('units.title')}
        subtitle={t('units.subtitle')}
        breadcrumbs={[{ label: tn('items.units.label') }]}
        actions={
          canWrite && (
            <>
              <Button
                variant="secondary"
                icon={ArrowLeftRight}
                disabled={!enoughUnits}
                onClick={() => setConvDialog({ kind: 'create' })}
              >
                {t('conversions.new')}
              </Button>
              <Button icon={Plus} onClick={() => setUnitDialog({ kind: 'create' })}>
                {t('units.new')}
              </Button>
            </>
          )
        }
      />

      {!canWrite && <Alert tone="info">{t('shared.readOnly')}</Alert>}
      {loadError && <LoadError message={loadError} onRetry={load} />}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title={t('units.listTitle')} description={t('units.listDescription')} />
          <DataTable
            columns={unitColumns}
            rows={units ?? []}
            rowKey={(u) => u.id}
            loading={loading}
            caption={t('units.listTitle')}
            empty={
              <EmptyState
                icon={Ruler}
                module="inventory"
                title={t('units.emptyTitle')}
                description={t('units.emptyBody')}
              />
            }
          />
        </Card>

        <Card className="min-w-0">
          <CardHeader
            title={t('conversions.title')}
            description={t('conversions.description')}
            actions={
              canWrite && (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Plus}
                  disabled={!enoughUnits}
                  onClick={() => setConvDialog({ kind: 'create' })}
                >
                  {tc('actions.add')}
                </Button>
              )
            }
          />
          <DataTable
            columns={convColumns}
            rows={convs ?? []}
            rowKey={(c) => c.id}
            loading={loading}
            caption={t('conversions.title')}
            empty={
              <EmptyState
                icon={ArrowLeftRight}
                module="inventory"
                title={t('conversions.emptyTitle')}
                description={
                  units && !enoughUnits ? t('conversions.needUnits') : t('conversions.emptyBody')
                }
              />
            }
          />
        </Card>
      </div>

      {units && enoughUnits && <Converter units={units} />}

      {unitDialog && (
        <UnitFormModal
          unit={unitDialog.kind === 'edit' ? unitDialog.unit : undefined}
          onClose={() => setUnitDialog(null)}
          onSubmit={async (input) => {
            try {
              if (unitDialog.kind === 'edit') {
                await api(`/inventory/units/${unitDialog.unit.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ name: input.name }),
                });
                toast.success(t('units.toast.updated'));
              } else {
                await api('/inventory/units', { method: 'POST', body: JSON.stringify(input) });
                toast.success(t('units.toast.created'));
              }
              load();
              return null;
            } catch (e) {
              return errorMessage(e, unitRules);
            }
          }}
        />
      )}

      {convDialog && units && (
        <ConversionFormModal
          units={units}
          conv={convDialog.kind === 'edit' ? convDialog.conv : undefined}
          onClose={() => setConvDialog(null)}
          onSubmit={async (input) => {
            try {
              if (convDialog.kind === 'edit') {
                await api(`/inventory/unit-conversions/${convDialog.conv.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(input),
                });
                toast.success(t('conversions.toast.updated'));
              } else {
                await api('/inventory/unit-conversions', {
                  method: 'POST',
                  body: JSON.stringify(input),
                });
                toast.success(t('conversions.toast.created'));
              }
              load();
              return null;
            } catch (e) {
              return errorMessage(e, convRules);
            }
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleteUnit || !!deleteConv}
        onClose={() => {
          setDeleteUnit(null);
          setDeleteConv(null);
        }}
        onConfirm={confirmDelete}
        loading={deleting}
        danger
        confirmLabel={tc('actions.delete')}
        title={
          deleteUnit
            ? t('units.deleteTitle', { code: deleteUnit.code })
            : t('conversions.deleteTitle')
        }
        message={
          deleteUnit
            ? t('units.deleteBody')
            : deleteConv
              ? t('conversions.deleteBody', { equation: equation(deleteConv) })
              : undefined
        }
      />
    </div>
  );
}

function UnitFormModal({
  unit,
  onClose,
  onSubmit,
}: {
  unit?: UnitRow;
  onClose: () => void;
  onSubmit: (input: UnitInput) => Promise<string | null>;
}) {
  const t = useT('reference');
  const tc = useT('common');
  const [code, setCode] = useState(unit?.code ?? '');
  const [name, setName] = useState(unit?.name ?? '');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedCode = code.trim().toUpperCase();
  const codeError = !unit && !UNIT_CODE.test(normalizedCode) ? t('units.form.codeInvalid') : null;
  const nameError = !name.trim() ? t('units.form.nameRequired') : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (codeError || nameError) return;
    setBusy(true);
    setError(null);
    const err = await onSubmit({ code: normalizedCode, name: name.trim() });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      loading={busy}
      title={unit ? t('units.form.editTitle', { code: unit.code }) : t('units.form.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="unit-form" loading={busy}>
            {unit ? tc('actions.save') : tc('actions.create')}
          </Button>
        </>
      }
    >
      <form id="unit-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {error && (
          <Alert tone="error" className="sm:col-span-2">
            {error}
          </Alert>
        )}
        <Field
          label={t('units.code')}
          required={!unit}
          hint={unit ? t('units.form.codeLocked') : t('units.form.codeHint')}
          error={touched ? codeError : undefined}
        >
          <Input
            dir="ltr"
            autoFocus={!unit}
            value={code}
            disabled={!!unit}
            maxLength={10}
            autoCapitalize="characters"
            className="font-mono uppercase"
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
        <Field label={t('units.name')} required error={touched ? nameError : undefined}>
          <Input
            autoFocus={!!unit}
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function UnitSelect({
  units,
  value,
  onChange,
}: {
  units: UnitRow[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT('reference');
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('conversions.selectUnit')}</option>
      {units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.code} — {u.name}
        </option>
      ))}
    </Select>
  );
}

function ConversionFormModal({
  units,
  conv,
  onClose,
  onSubmit,
}: {
  units: UnitRow[];
  conv?: RefUnitConversion;
  onClose: () => void;
  onSubmit: (input: RefUnitConversionInput) => Promise<string | null>;
}) {
  const t = useT('reference');
  const tc = useT('common');
  const f = useFormat();
  const [fromUnitId, setFrom] = useState(conv?.fromUnit.id ?? '');
  const [toUnitId, setTo] = useState(conv?.toUnit.id ?? '');
  const [factor, setFactor] = useState(conv?.factor ?? '');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeDecimal(factor);
  const fromError = !fromUnitId ? t('conversions.form.unitRequired') : null;
  const toError = !toUnitId
    ? t('conversions.form.unitRequired')
    : toUnitId === fromUnitId
      ? t('conversions.form.sameUnit')
      : null;
  const factorError = !isPositiveFactor(normalized) ? t('conversions.form.factorInvalid') : null;
  const from = units.find((u) => u.id === fromUnitId);
  const to = units.find((u) => u.id === toUnitId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (fromError || toError || factorError) return;
    setBusy(true);
    setError(null);
    const err = await onSubmit({ fromUnitId, toUnitId, factor: normalized });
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
      title={conv ? t('conversions.form.editTitle') : t('conversions.form.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="conversion-form" loading={busy}>
            {conv ? tc('actions.save') : tc('actions.create')}
          </Button>
        </>
      }
    >
      <form id="conversion-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem_1fr] sm:items-start">
          <Field label={t('conversions.from')} required error={touched ? fromError : undefined}>
            <UnitSelect units={units} value={fromUnitId} onChange={setFrom} />
          </Field>
          <Field
            label={t('conversions.factor')}
            required
            hint={t('conversions.form.factorHint')}
            error={touched ? factorError : undefined}
          >
            <Input numeric dir="ltr" value={factor} onChange={(e) => setFactor(e.target.value)} />
          </Field>
          <Field label={t('conversions.to')} required error={touched ? toError : undefined}>
            <UnitSelect units={units} value={toUnitId} onChange={setTo} />
          </Field>
        </div>
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm" aria-live="polite">
          <span className="me-2 text-slate-500">{t('conversions.preview')}</span>
          <span dir="ltr" className="inline-block font-semibold text-slate-900 tabular-nums">
            {t('conversions.equation', {
              from: from?.code ?? '?',
              factor: isPositiveFactor(normalized)
                ? f.number(normalized, { maximumFractionDigits: 6 })
                : '?',
              to: to?.code ?? '?',
            })}
          </span>
        </div>
      </form>
    </Modal>
  );
}

function Converter({ units }: { units: UnitRow[] }) {
  const t = useT('reference');
  const f = useFormat();
  const errorMessage = useErrorMessage();
  const [qty, setQty] = useState('1');
  const [fromUnitId, setFrom] = useState(units[0]?.id ?? '');
  const [toUnitId, setTo] = useState(units[1]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RefConvertResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const normalized = normalizeDecimal(qty);
  const qtyError = !QTY.test(normalized) ? t('conversions.converter.qtyInvalid') : null;
  const code = (id: string) => units.find((u) => u.id === id)?.code ?? '?';

  async function convert(e: React.FormEvent) {
    e.preventDefault();
    if (qtyError || !fromUnitId || !toUnitId) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const params = new URLSearchParams({ qty: normalized, fromUnitId, toUnitId });
      setResult(await api<RefConvertResult>(`/inventory/unit-conversions/convert?${params}`));
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status === 422
          ? t('conversions.converter.noRule')
          : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Calculator aria-hidden className="size-4 text-mod-inventory-strong" />
            {t('conversions.converter.title')}
          </span>
        }
        description={t('conversions.converter.description')}
      />
      <CardBody>
        <form
          onSubmit={convert}
          noValidate
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[10rem_1fr_1fr_auto] lg:items-start"
        >
          <Field label={t('conversions.converter.qty')} error={qtyError}>
            <Input
              numeric
              dir="ltr"
              value={qty}
              onChange={(e) => {
                setQty(e.target.value);
                setResult(null);
              }}
            />
          </Field>
          <Field label={t('conversions.from')}>
            <UnitSelect
              units={units}
              value={fromUnitId}
              onChange={(v) => {
                setFrom(v);
                setResult(null);
              }}
            />
          </Field>
          <Field label={t('conversions.to')}>
            <UnitSelect
              units={units}
              value={toUnitId}
              onChange={(v) => {
                setTo(v);
                setResult(null);
              }}
            />
          </Field>
          <div className="lg:pt-6.5">
            <Button
              type="submit"
              variant="secondary"
              icon={ArrowLeftRight}
              loading={busy}
              disabled={!!qtyError || !fromUnitId || !toUnitId}
              className="w-full lg:w-auto"
            >
              {t('conversions.converter.submit')}
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="mt-4 empty:hidden">
          {error && <Alert tone="warning">{error}</Alert>}
          {result && (
            <Alert tone="success" title={t('conversions.converter.result')}>
              <p dir="ltr" className="text-base font-semibold tabular-nums">
                {f.number(result.qty, { maximumFractionDigits: 6 })} {code(result.fromUnitId)} ={' '}
                {f.number(result.result, { maximumFractionDigits: 6 })} {code(result.toUnitId)}
              </p>
              <p className="mt-1 text-xs">{t(`conversions.converter.via_${result.via}`)}</p>
            </Alert>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
