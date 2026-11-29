'use client';

import { useEffect, useMemo, useState } from 'react';
import { ScrollText, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { StockAdjustmentInput, StockAdjustmentMode, StockAdjustmentResult } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  ProductPicker,
  QTY_RE,
  normaliseQty,
  useStockErrorText,
  useWarehouses,
  type PickedProduct,
} from '@/components/stock/stock-ui';
import { RecentMoves } from '@/components/stock/recent-moves';

interface Line extends PickedProduct {
  value: string;
  reason: string;
}

export default function AdjustmentsPage() {
  const t = useT('stock');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useStockErrorText();
  const { can } = useAuth();
  const warehouses = useWarehouses();

  const [warehouseId, setWarehouseId] = useState('');
  const [mode, setMode] = useState<StockAdjustmentMode>('counted');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StockAdjustmentResult | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!warehouseId && warehouses?.length) {
      setWarehouseId((warehouses.find((w) => w.isDefault) ?? warehouses[0]).id);
    }
  }, [warehouses, warehouseId]);

  const warehouse = warehouses?.find((w) => w.id === warehouseId);
  const taken = useMemo(() => new Set(lines.map((l) => l.productId)), [lines]);

  function lineError(l: Line): string | undefined {
    const v = normaliseQty(l.value);
    if (!v) return tc('form.required');
    if (!QTY_RE.test(v)) return tc('form.invalidNumber');
    if (mode === 'counted' && Number(v) < 0) return t('adjustments.negativeCount');
    if (mode === 'difference' && Number(v) === 0) return t('adjustments.zeroDiff');
    return undefined;
  }

  function diffOf(l: Line): number | null {
    const v = normaliseQty(l.value);
    if (!QTY_RE.test(v)) return null;
    return mode === 'counted' ? Number(v) - Number(l.quantity) : Number(v);
  }

  const reasonError = submitted && reason.trim().length < 3 ? tc('form.required') : undefined;
  const valid = reason.trim().length >= 3 && lines.length > 0 && lines.every((l) => !lineError(l));

  function update(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, at) => (at === i ? { ...l, ...patch } : l)));
  }

  function ask() {
    setSubmitted(true);
    setError(null);
    if (valid) setConfirming(true);
  }

  async function post() {
    setSaving(true);
    try {
      const body: StockAdjustmentInput = {
        warehouseId,
        mode,
        reason: reason.trim(),
        lines: lines.map((l) => ({
          productId: l.productId,
          quantity: normaliseQty(l.value),
          ...(l.reason.trim() ? { reason: l.reason.trim() } : {}),
        })),
      };
      const res = await api<StockAdjustmentResult>('/inventory/stock/adjustments', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setResult(res);
      toast.success(t('adjustments.done', { reference: res.reference }));
      setLines([]);
      setReason('');
      setSubmitted(false);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  }

  const header = (
    <PageHeader
      module="inventory"
      breadcrumbs={[{ label: t('levels.title'), href: '/inventory/stock' }, { label: t('adjustments.title') }]}
      title={t('adjustments.title')}
      subtitle={t('adjustments.subtitle')}
      actions={
        <Button variant="secondary" icon={ScrollText} href="/inventory/ledger">
          {t('levels.openLedger')}
        </Button>
      }
    />
  );

  if (!can('inventory.stock.adjust')) {
    return (
      <div className="mx-auto max-w-screen-xl space-y-6">
        {header}
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-screen-xl space-y-6">
      {header}

      {result && (
        <Alert tone="success" title={t('adjustments.done', { reference: result.reference })}>
          <ul className="mt-1 space-y-0.5">
            {result.lines.map((l) => (
              <li key={l.productId}>
                {l.name} — <span dir="ltr" className="tabular-nums">{f.qty(l.before)} → {f.qty(l.after)}</span>
              </li>
            ))}
          </ul>
          {result.skipped > 0 && <p className="mt-1">{t('adjustments.skipped', { count: result.skipped })}</p>}
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      <Card>
        <CardHeader title={t('adjustments.form')} />
        <CardBody className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('fields.warehouse')} required>
              <Select
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value);
                  setLines([]);
                }}
              >
                {warehouses?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('adjustments.mode')}>
              <Select value={mode} onChange={(e) => setMode(e.target.value as StockAdjustmentMode)}>
                <option value="counted">{t('adjustments.modeCounted')}</option>
                <option value="difference">{t('adjustments.modeDifference')}</option>
              </Select>
            </Field>
            <Field label={t('fields.reason')} required hint={t('adjustments.reasonHint')} error={reasonError} className="sm:col-span-2 lg:col-span-1">
              <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} invalid={Boolean(reasonError)} />
            </Field>
          </div>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">{t('lines.title')}</h2>
            <div className="max-w-xl">
              <ProductPicker
                warehouseId={warehouseId}
                exclude={taken}
                disabled={!warehouseId}
                onPick={(p) => setLines((ls) => [...ls, { ...p, value: mode === 'counted' ? p.quantity : '', reason: '' }])}
              />
            </div>

            {lines.length === 0 ? (
              <EmptyState icon={SlidersHorizontal} module="inventory" title={t('lines.empty')} />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="h-10 px-4 text-start">{t('fields.product')}</th>
                      <th scope="col" className="h-10 px-4 text-end">{t('lines.current')}</th>
                      <th scope="col" className="h-10 px-4 text-end">
                        {mode === 'counted' ? t('adjustments.counted') : t('adjustments.difference')}
                      </th>
                      <th scope="col" className="h-10 px-4 text-end">{t('adjustments.difference')}</th>
                      <th scope="col" className="hidden h-10 px-4 text-start md:table-cell">{t('lines.lineReason')}</th>
                      <th scope="col" className="h-10 w-12 px-2"><span className="sr-only">{tc('labels.actions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => {
                      const err = submitted ? lineError(l) : undefined;
                      const diff = diffOf(l);
                      return (
                        <tr key={l.productId} className="border-t border-slate-100 align-top">
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{l.name}</div>
                            <div dir="ltr" className="text-start font-mono text-xs text-slate-500">{l.sku}</div>
                          </td>
                          <td className="px-4 py-3 text-end tabular-nums">
                            {f.qty(l.quantity)} <span dir="ltr" className="text-xs text-slate-500">{l.unitCode}</span>
                          </td>
                          <td className="px-4 py-2">
                            <Field label={mode === 'counted' ? t('adjustments.counted') : t('adjustments.difference')} hideLabel error={err} className="ms-auto w-32">
                              <Input numeric value={l.value} invalid={Boolean(err)} onChange={(e) => update(i, { value: e.target.value })} />
                            </Field>
                          </td>
                          <td
                            className={
                              'px-4 py-3 text-end font-medium tabular-nums ' +
                              (diff == null || diff === 0 ? 'text-slate-500' : diff < 0 ? 'text-red-700' : 'text-emerald-700')
                            }
                          >
                            <span dir="ltr">{diff == null ? '—' : `${diff > 0 ? '+' : ''}${f.qty(diff)}`}</span>
                          </td>
                          <td className="hidden px-4 py-2 md:table-cell">
                            <Field label={t('lines.lineReason')} hideLabel>
                              <Input value={l.reason} maxLength={200} onChange={(e) => update(i, { reason: e.target.value })} />
                            </Field>
                          </td>
                          <td className="px-2 py-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              icon={Trash2}
                              aria-label={t('lines.remove', { name: l.name })}
                              onClick={() => setLines((ls) => ls.filter((_, at) => at !== i))}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </CardBody>
        <div className="sticky bottom-0 flex justify-end gap-2 rounded-b-xl border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur">
          <Button variant="secondary" disabled={!lines.length || saving} onClick={() => { setLines([]); setSubmitted(false); }}>
            {tc('actions.reset')}
          </Button>
          <Button onClick={ask} loading={saving} disabled={!lines.length}>
            {t('adjustments.submit')}
          </Button>
        </div>
      </Card>

      <RecentMoves type="ADJUSTMENT" title={t('adjustments.recent')} reloadKey={reloadKey} />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={post}
        loading={saving}
        title={t('adjustments.confirmTitle')}
        message={t('adjustments.confirmBody', { count: lines.length, warehouse: warehouse?.code ?? '' })}
        confirmLabel={t('adjustments.submit')}
      />
    </div>
  );
}
