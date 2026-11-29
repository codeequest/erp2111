'use client';

import { useState } from 'react';
import { Boxes, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import type { ProductDetail, ProductPackUnitInput, UnitRef } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  Input,
  Select,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { normaliseDecimal, useErrorText } from './ui';

const FACTOR = /^\d{1,14}(\.\d{1,4})?$/;

interface Row {
  unitId: string;
  factor: string;
  forPurchase: boolean;
  forSale: boolean;
  barcode: string;
}

/** Shows and edits the pack sizes of a product, e.g. 1 CTN = 24 PCS. */
export function PackUnitsCard({
  product,
  canWrite,
  onSaved,
}: {
  product: ProductDetail;
  canWrite: boolean;
  onSaved: (p: ProductDetail) => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [units, setUnits] = useState<UnitRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const base = product.baseUnit.code;

  async function startEditing() {
    setError(null);
    setRows(
      product.packUnits.map((u) => ({
        unitId: u.unit.id,
        factor: u.factor,
        forPurchase: u.forPurchase,
        forSale: u.forSale,
        barcode: u.barcode ?? '',
      })),
    );
    setEditing(true);
    if (!units) {
      try {
        const all = await api<UnitRef[]>('/inventory/units');
        setUnits(all.filter((u) => u.id !== product.baseUnit.id));
      } catch (e) {
        setError(errorText(e));
      }
    }
  }

  function update(i: number, patch: Partial<Row>) {
    setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  }

  async function save() {
    setError(null);
    for (const r of rows) {
      if (!r.unitId) return setError(t('packs.errorUnit'));
      const factor = normaliseDecimal(r.factor);
      if (!FACTOR.test(factor) || Number(factor) <= 0) {
        return setError(t('packs.errorFactor', { unit: base }));
      }
    }
    const body: { units: ProductPackUnitInput[] } = {
      units: rows.map((r) => ({
        unitId: r.unitId,
        factor: normaliseDecimal(r.factor),
        forPurchase: r.forPurchase,
        forSale: r.forSale,
        barcode: r.barcode.trim(),
      })),
    };
    setSaving(true);
    try {
      onSaved(
        await api<ProductDetail>(`/inventory/products/${product.id}/units`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      );
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  const usedUnits = new Set(rows.map((r) => r.unitId));
  const freeUnits = units?.filter((u) => !usedUnits.has(u.id)) ?? [];

  return (
    <Card>
      <CardHeader
        title={t('packs.title')}
        actions={
          canWrite &&
          !editing && (
            <Button variant="secondary" size="sm" icon={Pencil} onClick={startEditing}>
              {tc('actions.edit')}
            </Button>
          )
        }
      />
      <CardBody className="space-y-3">
        {error && <Alert tone="error">{error}</Alert>}

        {!editing ? (
          product.packUnits.length === 0 ? (
            <p className="text-sm text-slate-500">
              {t('packs.none', { unit: base })}
              {canWrite && ` ${t('packs.noneHint')}`}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {product.packUnits.map((u) => (
                <li key={u.unit.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <Boxes aria-hidden className="size-4 text-slate-400" />
                  <span className="font-medium">
                    1 {u.unit.code} = {f.qty(u.factor)} {base}
                  </span>
                  <span className="text-xs text-slate-500">
                    {[u.forPurchase && t('packs.purchase'), u.forSale && t('packs.sale')]
                      .filter(Boolean)
                      .join(' · ') || t('packs.unused')}
                  </span>
                  {u.barcode && (
                    <span dir="ltr" className="ms-auto font-mono text-xs text-slate-500">
                      {u.barcode}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <>
            {rows.length === 0 && <p className="text-sm text-slate-500">{t('packs.emptyEdit')}</p>}
            {rows.map((r, i) => (
              <div
                key={i}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 text-sm"
              >
                <span className="text-slate-500">1</span>
                <div className="w-40">
                  <Select
                    value={r.unitId}
                    onChange={(e) => update(i, { unitId: e.target.value })}
                    aria-label={t('packs.unit')}
                  >
                    <option value="">{t('packs.unitPlaceholder')}</option>
                    {units
                      ?.filter((u) => u.id === r.unitId || !usedUnits.has(u.id))
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code} — {u.name}
                        </option>
                      ))}
                  </Select>
                </div>
                <span className="text-slate-500">=</span>
                <Input
                  numeric
                  value={r.factor}
                  onChange={(e) => update(i, { factor: e.target.value })}
                  className="w-20"
                  aria-label={t('packs.factor', { unit: base })}
                  placeholder="24"
                />
                <span className="text-slate-500">{base}</span>
                <Input
                  value={r.barcode}
                  onChange={(e) => update(i, { barcode: e.target.value })}
                  className="w-44 font-mono text-xs"
                  dir="ltr"
                  aria-label={t('packs.barcode')}
                  placeholder={t('packs.barcodePlaceholder')}
                  maxLength={64}
                />
                <Checkbox
                  label={t('packs.purchase')}
                  checked={r.forPurchase}
                  onChange={(e) => update(i, { forPurchase: e.target.checked })}
                />
                <Checkbox
                  label={t('packs.sale')}
                  checked={r.forSale}
                  onChange={(e) => update(i, { forSale: e.target.checked })}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  icon={Trash2}
                  className="ms-auto hover:text-red-700"
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  aria-label={t('packs.remove')}
                />
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={Plus}
                onClick={() =>
                  setRows((rs) => [
                    ...rs,
                    { unitId: '', factor: '', forPurchase: true, forSale: true, barcode: '' },
                  ])
                }
                disabled={!units || freeUnits.length === 0}
                title={units && freeUnits.length === 0 ? t('packs.noFreeUnit') : undefined}
              >
                {t('packs.add')}
              </Button>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditing(false)}>
                  {tc('actions.cancel')}
                </Button>
                <Button icon={Save} onClick={save} loading={saving}>
                  {tc('actions.save')}
                </Button>
              </div>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}
