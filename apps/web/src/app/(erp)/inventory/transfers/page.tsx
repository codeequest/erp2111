'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ScrollText, Trash2 } from 'lucide-react';
import type { StockTransferInput, StockTransferResult } from '@erp/shared';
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
}

export default function TransfersPage() {
  const t = useT('stock');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useStockErrorText();
  const { can } = useAuth();
  const warehouses = useWarehouses();

  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StockTransferResult | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!fromId && warehouses?.length) {
      const def = warehouses.find((w) => w.isDefault) ?? warehouses[0];
      setFromId(def.id);
      setToId(warehouses.find((w) => w.id !== def.id)?.id ?? '');
    }
  }, [warehouses, fromId]);

  const code = (id: string) => warehouses?.find((w) => w.id === id)?.code ?? '';
  const taken = useMemo(() => new Set(lines.map((l) => l.productId)), [lines]);
  const same = Boolean(fromId) && fromId === toId;

  function lineError(l: Line): string | undefined {
    const v = normaliseQty(l.value);
    if (!v) return tc('form.required');
    if (!QTY_RE.test(v) || v.startsWith('-')) return tc('form.invalidNumber');
    if (Number(v) <= 0) return tc('form.positive');
    if (Number(v) > Number(l.quantity)) return t('transfers.exceeds');
    return undefined;
  }

  const valid = !same && Boolean(fromId && toId) && lines.length > 0 && lines.every((l) => !lineError(l));

  function ask() {
    setSubmitted(true);
    setError(null);
    if (valid) setConfirming(true);
  }

  async function post() {
    setSaving(true);
    try {
      const body: StockTransferInput = {
        fromWarehouseId: fromId,
        toWarehouseId: toId,
        ...(note.trim() ? { note: note.trim() } : {}),
        lines: lines.map((l) => ({ productId: l.productId, quantity: normaliseQty(l.value) })),
      };
      const res = await api<StockTransferResult>('/inventory/stock/transfers', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setResult(res);
      toast.success(t('transfers.done', { reference: res.reference }));
      setLines([]);
      setNote('');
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
      breadcrumbs={[{ label: t('levels.title'), href: '/inventory/stock' }, { label: t('transfers.title') }]}
      title={t('transfers.title')}
      subtitle={t('transfers.subtitle')}
      actions={
        <Button variant="secondary" icon={ScrollText} href="/inventory/ledger?type=TRANSFER_OUT">
          {t('levels.openLedger')}
        </Button>
      }
    />
  );

  if (!can('inventory.stock.transfer')) {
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
        <Alert tone="success" title={t('transfers.done', { reference: result.reference })}>
          <ul className="mt-1 space-y-0.5">
            {result.lines.map((l) => (
              <li key={l.productId}>
                {l.name} — <span className="tabular-nums">{f.qty(l.quantity)}</span>{' '}
                <span dir="ltr">({code(result.fromWarehouseId)} → {code(result.toWarehouseId)})</span>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      <Card>
        <CardHeader title={t('transfers.form')} />
        <CardBody className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('fields.from')} required>
              <Select
                value={fromId}
                onChange={(e) => {
                  setFromId(e.target.value);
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
            <Field label={t('fields.to')} required error={same ? t('transfers.sameWarehouse') : undefined}>
              <Select value={toId} invalid={same} onChange={(e) => setToId(e.target.value)}>
                <option value="" disabled>
                  —
                </option>
                {warehouses?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('fields.note')} className="sm:col-span-2 lg:col-span-1">
              <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">{t('lines.title')}</h2>
            <div className="max-w-xl">
              <ProductPicker
                warehouseId={fromId}
                exclude={taken}
                disabled={!fromId}
                onPick={(p) => setLines((ls) => [...ls, { ...p, value: '' }])}
              />
            </div>
            {lines.length === 0 ? (
              <EmptyState icon={ArrowLeftRight} module="inventory" title={t('lines.empty')} />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="h-10 px-4 text-start">{t('fields.product')}</th>
                      <th scope="col" className="h-10 px-4 text-end">{t('transfers.available')}</th>
                      <th scope="col" className="h-10 px-4 text-end">{t('fields.quantity')}</th>
                      <th scope="col" className="h-10 w-12 px-2"><span className="sr-only">{tc('labels.actions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => {
                      const err = submitted || l.value ? lineError(l) : undefined;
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
                            <Field label={t('fields.quantity')} hideLabel error={err} className="ms-auto w-32">
                              <Input
                                numeric
                                value={l.value}
                                invalid={Boolean(err)}
                                onChange={(e) =>
                                  setLines((ls) => ls.map((x, at) => (at === i ? { ...x, value: e.target.value } : x)))
                                }
                              />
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
          <Button icon={ArrowLeftRight} onClick={ask} loading={saving} disabled={!lines.length || same}>
            {t('transfers.submit')}
          </Button>
        </div>
      </Card>

      <RecentMoves type="TRANSFER_OUT" title={t('transfers.recent')} reloadKey={reloadKey} />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={post}
        loading={saving}
        title={t('transfers.confirmTitle')}
        message={t('transfers.confirmBody', { count: lines.length, from: code(fromId), to: code(toId) })}
        confirmLabel={t('transfers.submit')}
      />
    </div>
  );
}
