'use client';

import { useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import {
  BULK_PRICE_ROUNDING,
  type BulkPriceRequest,
  type BulkPriceResult,
  type BulkPriceRounding,
  type BulkPriceTarget,
  type CategoryNode,
} from '@erp/shared';
import { Alert, Button, Checkbox, Field, Input, Modal, Select } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { normaliseDecimal, useErrorText } from './ui';

const PERCENT = /^-?\d{1,4}(\.\d{1,2})?$/;

/**
 * Sale and / or purchase price ± % for a category or the selected products:
 * fill in → preview (dry run: how many products change, first 50) → apply.
 */
export function BulkPriceDialog({
  open,
  onClose,
  categories,
  selectedIds,
  canSeeCost,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  categories: CategoryNode[];
  /** When given (non-empty), the dialog starts on "selected products". */
  selectedIds: string[];
  canSeeCost: boolean;
  onDone: (result: BulkPriceResult) => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();

  const [scope, setScope] = useState<'category' | 'selection'>('category');
  const [categoryId, setCategoryId] = useState('');
  const [includeSub, setIncludeSub] = useState(true);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [percent, setPercent] = useState('');
  const [target, setTarget] = useState<BulkPriceTarget>('sale');
  const [rounding, setRounding] = useState<BulkPriceRounding>('0.01');
  const [preview, setPreview] = useState<BulkPriceResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset when (re)opened.
  useEffect(() => {
    if (!open) return;
    setScope(selectedIds.length ? 'selection' : 'category');
    setPreview(null);
    setError(null);
  }, [open, selectedIds.length]);

  // Any change invalidates the preview.
  useEffect(() => {
    setPreview(null);
  }, [scope, categoryId, includeSub, includeInactive, percent, target, rounding]);

  const pct = normaliseDecimal(percent).replace(/^\+/, '');
  const pctNum = Number(pct);
  const percentValid = PERCENT.test(pct) && pctNum > -90 && pctNum <= 1000 && pctNum !== 0;
  const scopeValid = scope === 'selection' ? selectedIds.length > 0 : categoryId !== '';
  const valid = percentValid && scopeValid;

  function body(dryRun: boolean): BulkPriceRequest {
    return {
      scope,
      ...(scope === 'category'
        ? { categoryId, includeSubcategories: includeSub, includeInactive }
        : { ids: selectedIds }),
      percent: pct,
      target: canSeeCost ? target : 'sale',
      rounding,
      dryRun,
    };
  }

  async function run(dryRun: boolean) {
    setBusy(dryRun ? 'preview' : 'apply');
    setError(null);
    try {
      const res = await api<BulkPriceResult>('/inventory/products/bulk-price', {
        method: 'POST',
        body: JSON.stringify(body(dryRun)),
      });
      if (dryRun) setPreview(res);
      else onDone(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const showSale = !canSeeCost || target !== 'purchase';
  const showPurchase = canSeeCost && target !== 'sale';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      loading={busy === 'apply'}
      title={t('bulkPrice.title')}
      description={t('bulkPrice.description')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy === 'apply'}>
            {tc('actions.cancel')}
          </Button>
          {preview && preview.updated > 0 ? (
            <Button onClick={() => run(false)} loading={busy === 'apply'}>
              {t('bulkPrice.apply', { count: preview.updated })}
            </Button>
          ) : (
            <Button
              icon={Eye}
              onClick={() => run(true)}
              loading={busy === 'preview'}
              disabled={!valid}
            >
              {t('bulkPrice.preview')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">{t('bulkPrice.scope')}</legend>
          <div className="flex flex-wrap gap-x-6">
            <label className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-700 pointer-fine:min-h-9">
              <input
                type="radio"
                name="bp-scope"
                checked={scope === 'category'}
                onChange={() => setScope('category')}
                className="accent-primary"
              />
              {t('bulkPrice.scopeCategory')}
            </label>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-700 pointer-fine:min-h-9">
              <input
                type="radio"
                name="bp-scope"
                checked={scope === 'selection'}
                disabled={!selectedIds.length}
                onChange={() => setScope('selection')}
                className="accent-primary"
              />
              {t('bulkPrice.scopeSelection', { count: selectedIds.length })}
            </label>
          </div>
        </fieldset>

        {scope === 'category' && (
          <div className="grid gap-x-4 sm:grid-cols-2">
            <Field label={t('fields.category')} required className="sm:col-span-2">
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{t('form.choose')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.path}
                  </option>
                ))}
              </Select>
            </Field>
            <Checkbox
              label={t('bulkPrice.includeSub')}
              checked={includeSub}
              onChange={(e) => setIncludeSub(e.target.checked)}
            />
            <Checkbox
              label={t('bulkPrice.includeInactive')}
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
            />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('bulkPrice.percent')} required hint={t('bulkPrice.percentHint')}>
            <Input
              numeric
              value={percent}
              onChange={(e) => setPercent(e.target.value)}
              placeholder="+5 / -10"
              dir="ltr"
              invalid={percent.trim() !== '' && !percentValid}
            />
          </Field>
          {canSeeCost && (
            <Field label={t('bulkPrice.target')}>
              <Select value={target} onChange={(e) => setTarget(e.target.value as BulkPriceTarget)}>
                <option value="sale">{t('bulkPrice.targets.sale')}</option>
                <option value="purchase">{t('bulkPrice.targets.purchase')}</option>
                <option value="both">{t('bulkPrice.targets.both')}</option>
              </Select>
            </Field>
          )}
          <Field label={t('bulkPrice.rounding')}>
            <Select
              value={rounding}
              onChange={(e) => setRounding(e.target.value as BulkPriceRounding)}
            >
              {BULK_PRICE_ROUNDING.map((r) => (
                <option key={r} value={r}>
                  {f.money(r)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        {preview && (
          <div className="space-y-3">
            <Alert tone={preview.updated > 0 ? 'warning' : 'info'}>
              {preview.updated > 0
                ? t('bulkPrice.previewSummary', {
                    count: preview.updated,
                    matched: preview.matched,
                    unchanged: preview.unchanged,
                  })
                : t('bulkPrice.nothing', { matched: preview.matched })}
            </Alert>
            {preview.sample.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t('bulkPrice.sampleCaption')}</caption>
                  <thead className="sticky top-0 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th scope="col" className="h-9 px-3 text-start">
                        {t('fields.product')}
                      </th>
                      {showSale && (
                        <th scope="col" className="h-9 px-3 text-end">
                          {t('fields.salePrice')}
                        </th>
                      )}
                      {showPurchase && (
                        <th scope="col" className="h-9 px-3 text-end">
                          {t('fields.purchasePrice')}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sample.map((c) => (
                      <tr key={c.id} className="border-t border-slate-100">
                        <td className="px-3 py-1.5">
                          <span className="block text-slate-900">{c.name}</span>
                          <span dir="ltr" className="font-mono text-xs text-slate-500">
                            {c.sku}
                          </span>
                        </td>
                        {showSale && <PriceChange change={c.salePrice} />}
                        {showPurchase && <PriceChange change={c.purchasePrice} />}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {preview.updated > preview.sample.length && (
              <p className="text-xs text-slate-500">
                {t('bulkPrice.sampleOnly', { count: preview.sample.length })}
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function PriceChange({ change }: { change?: { from: string; to: string } }) {
  const f = useFormat();
  if (!change) return <td className="px-3 py-1.5 text-end text-slate-400">—</td>;
  return (
    <td className="px-3 py-1.5 text-end whitespace-nowrap tabular-nums">
      <span className="text-slate-400 line-through">{f.money(change.from)}</span>{' '}
      <span className="font-medium text-slate-900">{f.money(change.to)}</span>
    </td>
  );
}
