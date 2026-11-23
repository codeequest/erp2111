'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { Minus, Plus, Printer } from 'lucide-react';
import type { PriceListRow, ProductLabel } from '@erp/shared';
import { api } from '@/lib/api';
import { Barcode } from '@/components/products/barcode';
import { useErrorText } from '@/components/products/ui';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  PageHeader,
  Select,
  Spinner,
  focusRing,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';

const SIZES = {
  small: {
    w: 38,
    h: 25,
    bar: 22,
    name: 'text-[7pt]',
    price: 'text-[9pt]',
  },
  medium: {
    w: 50,
    h: 30,
    bar: 28,
    name: 'text-[8pt]',
    price: 'text-[11pt]',
  },
  large: {
    w: 70,
    h: 40,
    bar: 36,
    name: 'text-[10pt]',
    price: 'text-[14pt]',
  },
} as const;
type Size = keyof typeof SIZES;

const MAX_COPIES = 100;

export default function LabelsPage() {
  return (
    <Suspense fallback={<Spinner label="…" className="py-16" />}>
      <Labels />
    </Suspense>
  );
}

function Labels() {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const params = useSearchParams();
  const ids = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean), [params]);

  const [priceLists, setPriceLists] = useState<PriceListRow[]>([]);
  const [priceListId, setPriceListId] = useState('');
  const [labels, setLabels] = useState<ProductLabel[] | null>(null);
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [size, setSize] = useState<Size>('medium');
  const [showPrice, setShowPrice] = useState(true);
  const [showSku, setShowSku] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PriceListRow[]>('/inventory/price-lists')
      .then(setPriceLists)
      .catch(() => setPriceLists([]));
  }, []);

  useEffect(() => {
    if (!ids.length) return setLabels([]);
    const q = new URLSearchParams({ ids: ids.join(',') });
    if (priceListId) q.set('priceListId', priceListId);
    api<ProductLabel[]>(`/inventory/products/labels?${q}`)
      .then(setLabels)
      .catch((e) => setError(errorText(e)));
  }, [ids, priceListId, errorText]);

  const s = SIZES[size];
  const sheet = (labels ?? []).flatMap((l) =>
    Array.from({ length: copies[l.id] ?? 1 }, (_, i) => ({ label: l, key: `${l.id}-${i}` })),
  );
  const setCount = (id: string, n: number) =>
    setCopies((c) => ({ ...c, [id]: Math.max(0, Math.min(MAX_COPIES, n)) }));

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Only the label sheet is printed */}
      <style>{`
        @media print {
          @page { margin: 8mm; }
          body * { visibility: hidden !important; }
          .label-sheet, .label-sheet * { visibility: visible !important; }
          .label-sheet { position: absolute; left: 0; top: 0; padding: 0 !important; border: 0 !important; background: white !important; }
        }
      `}</style>

      <PageHeader
        className="print:hidden"
        module="inventory"
        breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: t('labels.title') }]}
        title={t('labels.title')}
        subtitle={t('labels.subtitle')}
        actions={
          <Button icon={Printer} onClick={() => window.print()} disabled={!sheet.length}>
            {t('labels.print', { count: sheet.length })}
          </Button>
        }
      />

      {error && (
        <Alert tone="error" className="print:hidden">
          {error}
        </Alert>
      )}

      {!ids.length ? (
        <Card className="print:hidden">
          <EmptyState
            module="inventory"
            icon={Printer}
            title={t('labels.noneTitle')}
            description={t('labels.none')}
          />
        </Card>
      ) : !labels ? (
        <Spinner label={tc('labels.loading')} className="py-16" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
          <aside className="space-y-4 print:hidden">
            <Card className="space-y-3 p-4">
              <Field label={t('labels.size')}>
                <Select value={size} onChange={(e) => setSize(e.target.value as Size)}>
                  {(Object.keys(SIZES) as Size[]).map((k) => (
                    <option key={k} value={k}>
                      {t(`labels.sizes.${k}`)} · {SIZES[k].w} × {SIZES[k].h} mm
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('labels.price')}>
                <Select
                  value={priceListId}
                  onChange={(e) => setPriceListId(e.target.value)}
                  disabled={!showPrice}
                >
                  <option value="">{t('fields.salePrice')}</option>
                  {priceLists.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-col">
                <Checkbox
                  label={t('labels.showPrice')}
                  checked={showPrice}
                  onChange={(e) => setShowPrice(e.target.checked)}
                />
                <Checkbox
                  label={t('labels.showSku')}
                  checked={showSku}
                  onChange={(e) => setShowSku(e.target.checked)}
                />
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700">
                <span>{t('labels.copies')}</span>
                <span className="flex gap-1">
                  {[1, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCopies(Object.fromEntries(labels.map((l) => [l.id, n])))}
                      className={clsx(
                        'rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-50',
                        focusRing,
                      )}
                      title={t('labels.eachTitle', { count: n })}
                    >
                      {t('labels.all', { count: n })}
                    </button>
                  ))}
                </span>
              </div>
              <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
                {labels.map((l) => {
                  const n = copies[l.id] ?? 1;
                  return (
                    <li key={l.id} className="flex items-center gap-2 px-4 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-slate-900">{l.name}</span>
                        <span dir="ltr" className="font-mono text-xs text-slate-500">
                          {l.sku}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Minus}
                        onClick={() => setCount(l.id, n - 1)}
                        aria-label={t('labels.fewer', { sku: l.sku })}
                      />
                      <input
                        value={n}
                        onChange={(e) =>
                          setCount(l.id, Number(e.target.value.replace(/\D/g, '')) || 0)
                        }
                        inputMode="numeric"
                        aria-label={t('labels.count', { sku: l.sku })}
                        className={clsx(
                          'h-9 w-12 rounded-md border border-slate-300 px-1 text-center text-sm tabular-nums',
                          focusRing,
                        )}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        icon={Plus}
                        onClick={() => setCount(l.id, n + 1)}
                        aria-label={t('labels.more', { sku: l.sku })}
                      />
                    </li>
                  );
                })}
              </ul>
            </Card>
          </aside>

          {/* Preview = what is printed */}
          <div className="label-sheet flex flex-wrap content-start gap-[2mm] rounded-xl border border-slate-200 bg-slate-100 p-4">
            {sheet.map(({ label: l, key }) => (
              <div
                key={key}
                className="flex flex-col items-center justify-between overflow-hidden rounded-sm border border-slate-300 bg-white px-[1.5mm] py-[1mm] text-black break-inside-avoid print:rounded-none print:border-dashed"
                style={{ width: `${s.w}mm`, height: `${s.h}mm` }}
              >
                <div
                  className={clsx(
                    'w-full truncate text-center leading-tight font-semibold',
                    s.name,
                  )}
                >
                  {l.name}
                </div>
                <div className="flex min-h-0 w-full flex-1 items-center justify-center">
                  <Barcode value={l.barcode ?? l.sku} height={s.bar} />
                </div>
                <div className="flex w-full items-baseline justify-between gap-1 leading-none">
                  {showSku ? (
                    <span dir="ltr" className="truncate font-mono text-[6pt] text-slate-600">{l.sku}</span>
                  ) : (
                    <span />
                  )}
                  {showPrice && (
                    <span className={clsx('font-bold whitespace-nowrap tabular-nums', s.price)}>
                      {f.money(l.price)}
                      <span className="ms-0.5 text-[6pt] font-normal">/{l.unitCode}</span>
                    </span>
                  )}
                </div>
              </div>
            ))}
            {!sheet.length && (
              <p className="w-full py-10 text-center text-sm text-slate-500">
                {t('labels.zero')}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
