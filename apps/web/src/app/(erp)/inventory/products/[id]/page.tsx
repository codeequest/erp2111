'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import clsx from 'clsx';
import { AlertTriangle, Pencil, Power, PowerOff } from 'lucide-react';
import type { ProductDetail } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  PageHeader,
  Spinner,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ActiveBadge, marginClass, useErrorText } from '@/components/products/ui';
import { PackUnitsCard } from '@/components/products/pack-units-card';
import { ProductImageCard } from '@/components/products/product-image-card';
import { ProductHistoryCard } from '@/components/products/product-history-card';
import { ProductPricesCard } from '@/components/products/product-prices-card';

export default function ProductDetailPage() {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can('inventory.product.write');

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProductDetail>(`/inventory/products/${id}`)
      .then(setProduct)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  async function toggleActive() {
    if (!product) return;
    setBusy(true);
    try {
      const action = product.isActive ? 'deactivate' : 'activate';
      setProduct(
        await api<ProductDetail>(`/inventory/products/${id}/${action}`, { method: 'POST' }),
      );
      setConfirming(false);
      toast.success(tc('toast.updated'));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          module="inventory"
          breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: '…' }]}
          title={error ? t('title') : '…'}
        />
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : (
          <Spinner label={tc('labels.loading')} className="py-16" />
        )}
      </div>
    );
  }

  const low =
    Number(product.minStock) > 0 && Number(product.stockOnHand) < Number(product.minStock);
  const version = `${product.updatedAt}|${JSON.stringify(product.packUnits)}`;
  const showCost = product.cost !== undefined;
  const unit = product.baseUnit.code;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: product.name }]}
        title={product.name}
        status={<ActiveBadge active={product.isActive} />}
        subtitle={
          <span dir="ltr" className="font-mono">
            {product.sku}
            {product.barcode && ` · ${product.barcode}`}
          </span>
        }
        actions={
          canWrite && (
            <>
              <Button
                variant="secondary"
                icon={product.isActive ? PowerOff : Power}
                onClick={() => setConfirming(true)}
              >
                {product.isActive ? t('actions.deactivate') : t('actions.activate')}
              </Button>
              <Button icon={Pencil} href={`/inventory/products/${id}/edit`}>
                {tc('actions.edit')}
              </Button>
            </>
          )
        }
      />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={toggleActive}
        loading={busy}
        title={product.isActive ? t('detail.deactivateTitle') : t('detail.activateTitle')}
        message={product.isActive ? t('detail.deactivateBody') : t('detail.activateBody')}
        confirmLabel={product.isActive ? t('actions.deactivate') : t('actions.activate')}
      />

      {!product.isActive && <Alert tone="info">{t('detail.inactiveNotice')}</Alert>}

      {/* Key figures */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t('fields.salePrice')} value={f.money(product.salePrice)} />
        <Stat
          label={t('fields.onHand')}
          value={`${f.qty(product.stockOnHand)} ${unit}`}
          warn={low ? t('list.belowMin', { min: f.qty(product.minStock) }) : undefined}
        />
        <Stat
          label={t('fields.minStock')}
          value={Number(product.minStock) > 0 ? f.qty(product.minStock) : t('detail.off')}
        />
        {showCost && (
          <Stat
            label={t('fields.margin')}
            value={product.marginPercent == null ? '—' : f.percent(product.marginPercent, true)}
            valueClass={marginClass(product.marginPercent)}
          />
        )}
      </div>

      {showCost && (
        <Card>
          <CardHeader title={t('detail.costTitle')} description={t('detail.costHint')} />
          <CardBody>
            <dl className="grid gap-4 text-sm sm:grid-cols-3 lg:grid-cols-5">
              <Figure label={t('fields.purchasePrice')} value={f.money(product.purchasePrice)} />
              <Figure label={t('fields.averageCost')} value={f.money(product.averageCost)} />
              <Figure label={t('fields.cost')} value={f.money(product.cost)} strong />
              <Figure label={t('fields.profit')} value={f.money(product.profit)} />
              <Figure
                label={t('fields.margin')}
                value={product.marginPercent == null ? '—' : f.percent(product.marginPercent, true)}
                className={marginClass(product.marginPercent)}
                strong
              />
            </dl>
          </CardBody>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          <ProductImageCard product={product} canWrite={canWrite} onSaved={setProduct} />

          <Card>
            <CardHeader title={tc('actions.details')} />
            <CardBody>
              <dl className="space-y-3 text-sm">
                <Row label={t('fields.category')} value={product.category?.name} />
                <Row
                  label={t('fields.baseUnit')}
                  value={`${product.baseUnit.code} — ${product.baseUnit.name}`}
                />
                <Row
                  label={t('fields.taxRate')}
                  value={
                    product.taxRate
                      ? `${product.taxRate.name} (${f.percent(product.taxRate.rate, true)})`
                      : t('form.companyDefault')
                  }
                />
                <Row
                  label={t('fields.preferredSupplier')}
                  value={
                    product.preferredSupplier
                      ? `${product.preferredSupplier.code} — ${product.preferredSupplier.name}`
                      : null
                  }
                />
                <Row label={t('fields.description')} value={product.description} />
                <Row label={tc('labels.createdAt')} value={f.dateTime(product.createdAt)} />
                <Row label={tc('labels.updatedAt')} value={f.dateTime(product.updatedAt)} />
              </dl>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <PackUnitsCard product={product} canWrite={canWrite} onSaved={setProduct} />
          <ProductPricesCard productId={product.id} version={version} />

          <Card>
            <CardHeader title={t('detail.stockTitle')} />
            <CardBody>
              {product.stockByWarehouse.length === 0 ? (
                <p className="text-sm text-slate-500">{t('detail.noStock')}</p>
              ) : (
                <table className="w-full text-sm">
                  <caption className="sr-only">{t('detail.stockTitle')}</caption>
                  <tbody className="divide-y divide-slate-100">
                    {product.stockByWarehouse.map((s) => (
                      <tr key={s.warehouse.id}>
                        <td className="py-2 text-start">
                          <span dir="ltr" className="font-mono text-xs text-slate-500">
                            {s.warehouse.code}
                          </span>{' '}
                          {s.warehouse.name}
                        </td>
                        <td className="py-2 text-end tabular-nums">
                          {f.qty(s.quantity)} {unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>

          {product.recentMoves && (
            <Card>
              <CardHeader title={t('detail.movesTitle')} />
              <CardBody>
                {product.recentMoves.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('detail.noMoves')}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-slate-500">
                        <tr>
                          <th scope="col" className="py-2 pe-3 text-start font-medium">
                            {tc('labels.date')}
                          </th>
                          <th scope="col" className="py-2 pe-3 text-start font-medium">
                            {t('detail.moveType')}
                          </th>
                          <th scope="col" className="py-2 pe-3 text-start font-medium">
                            {t('detail.warehouse')}
                          </th>
                          <th scope="col" className="py-2 pe-3 text-start font-medium">
                            {tc('labels.reference')}
                          </th>
                          <th scope="col" className="py-2 text-end font-medium">
                            {tc('labels.quantity')}
                          </th>
                          {showCost && (
                            <th scope="col" className="py-2 ps-3 text-end font-medium">
                              {t('detail.unitCost')}
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {product.recentMoves.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2 pe-3 whitespace-nowrap text-slate-600">
                              {f.dateTime(m.createdAt)}
                            </td>
                            <td className="py-2 pe-3">
                              {t.raw(
                                `moveTypes.${m.type}`,
                                undefined,
                                m.type.replaceAll('_', ' ').toLowerCase(),
                              )}
                            </td>
                            <td dir="ltr" className="py-2 pe-3 text-start font-mono text-xs">
                              {m.warehouse.code}
                            </td>
                            <td className="py-2 pe-3 text-slate-600">
                              {m.reference ?? m.reason ?? '—'}
                            </td>
                            <td
                              className={clsx(
                                'py-2 text-end tabular-nums',
                                Number(m.quantity) < 0 ? 'text-red-700' : 'text-emerald-700',
                              )}
                            >
                              <span dir="ltr">
                                {Number(m.quantity) > 0 ? '+' : ''}
                                {f.qty(m.quantity)}
                              </span>
                            </td>
                            {showCost && (
                              <td className="py-2 ps-3 text-end tabular-nums">
                                {f.money(m.unitCost)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardBody>
            </Card>
          )}

          <ProductHistoryCard productId={product.id} version={version} />
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  warn,
  valueClass,
}: {
  label: string;
  value: string;
  warn?: string;
  valueClass?: string;
}) {
  return (
    <Card className="p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p
        className={clsx(
          'mt-1 text-xl font-semibold tabular-nums',
          warn ? 'text-amber-800' : (valueClass ?? 'text-slate-900'),
        )}
      >
        {value}
      </p>
      {warn && (
        <p className="mt-1 flex items-center gap-1 text-xs text-amber-800">
          <AlertTriangle aria-hidden className="size-3" /> {warn}
        </p>
      )}
    </Card>
  );
}

function Figure({
  label,
  value,
  strong,
  className,
}: {
  label: string;
  value: string;
  strong?: boolean;
  className?: string;
}) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd
        className={clsx(
          'mt-0.5 tabular-nums',
          strong ? 'text-base font-semibold' : 'text-slate-900',
          className ?? 'text-slate-900',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-slate-900">{value || '—'}</dd>
    </div>
  );
}
