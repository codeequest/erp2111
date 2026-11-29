'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import type { ThreeWayLine, ThreeWayMatch } from '@erp/shared';
import { Alert, Card, CardHeader, DataTable, Skeleton, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { ThreeWayBadge } from './ui';

/**
 * Three-way match (ordered / received / billed) of a purchase order.
 * Pass `data` (bill detail) or `purchaseOrderId` (fetched; `reloadKey` refetches).
 */
export function ThreeWayCard({
  data,
  purchaseOrderId,
  reloadKey,
}: {
  data?: ThreeWayMatch | null;
  purchaseOrderId?: string;
  reloadKey?: unknown;
}) {
  const t = useT('receiving');
  const f = useFormat();
  const [fetched, setFetched] = useState<ThreeWayMatch | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (data !== undefined || !purchaseOrderId) return;
    let cancelled = false;
    api<ThreeWayMatch>(`/purchasing/receipts/three-way/${purchaseOrderId}`)
      .then((r) => !cancelled && (setFetched(r), setFailed(false)))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [data, purchaseOrderId, reloadKey]);

  const match = data ?? fetched;
  const nonZero = (v: string) => Number(v) !== 0;

  const columns: DataTableColumn<ThreeWayLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('receipts.lines.product'),
      cell: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku} · {l.unit.code}
          </div>
        </div>
      ),
    },
    {
      key: 'ordered',
      header: t('threeWay.ordered'),
      align: 'end',
      cell: (l) => <Amounts qty={f.qty(l.orderedQty)} amount={f.money(l.orderedAmount)} />,
    },
    {
      key: 'received',
      header: t('threeWay.received'),
      align: 'end',
      cell: (l) => <Amounts qty={f.qty(l.receivedQty)} amount={f.money(l.receivedAmount)} />,
    },
    {
      key: 'billed',
      header: t('threeWay.billed'),
      align: 'end',
      cell: (l) => (
        <div>
          <Amounts qty={f.qty(l.billedQty)} amount={f.money(l.billedAmount)} />
          {nonZero(l.draftBilledQty) && (
            <div className="text-xs text-slate-500">{t('threeWay.draft', { qty: f.qty(l.draftBilledQty) })}</div>
          )}
        </div>
      ),
    },
    {
      key: 'netPrice',
      header: t('threeWay.netPrice'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (l) => <span className="tabular-nums">{f.money(l.poNetPrice)}</span>,
    },
    {
      key: 'qtyVar',
      header: t('threeWay.qtyVariance'),
      align: 'end',
      cell: (l) => (
        <span className={clsx('tabular-nums', Number(l.qtyVariance) > 0 ? 'font-semibold text-red-700' : 'text-slate-700')}>
          {nonZero(l.qtyVariance) ? f.qty(l.qtyVariance) : '—'}
        </span>
      ),
    },
    {
      key: 'priceVar',
      header: t('threeWay.priceVariance'),
      align: 'end',
      cell: (l) => (
        <span className={clsx('tabular-nums', nonZero(l.priceVariance) ? 'font-semibold text-red-700' : 'text-slate-700')}>
          {nonZero(l.priceVariance) ? f.money(l.priceVariance) : '—'}
        </span>
      ),
    },
    { key: 'status', header: t('threeWay.status'), cell: (l) => <ThreeWayBadge status={l.status} /> },
  ];

  return (
    <Card className="overflow-hidden">
      <CardHeader title={t('threeWay.title')} description={t('threeWay.description')} />
      {failed && !match ? (
        <div className="p-4">
          <Alert tone="error">{t('threeWay.loadFailed')}</Alert>
        </div>
      ) : !match ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-2/3" />
        </div>
      ) : (
        <>
          <div className="px-4 pt-4 md:px-5">
            <Alert tone={match.hasVariance ? 'warning' : 'success'}>
              {match.hasVariance ? t('threeWay.varianceAlert') : t('threeWay.okAlert')}
            </Alert>
          </div>
          <div className="mt-4">
            <DataTable
              caption={t('threeWay.title')}
              columns={columns}
              rows={match.lines}
              rowKey={(l) => l.purchaseOrderLineId}
            />
          </div>
          <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 px-4 py-3 text-sm sm:grid-cols-4 md:px-5">
            {(
              [
                ['ordered', match.totals.orderedAmount],
                ['received', match.totals.receivedAmount],
                ['billed', match.totals.billedAmount],
                ['priceVariance', match.totals.priceVariance],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-slate-500">{t(`threeWay.${k}`)}</dt>
                <dd
                  className={clsx(
                    'font-semibold tabular-nums',
                    k === 'priceVariance' && nonZero(v) ? 'text-red-700' : 'text-slate-900',
                  )}
                >
                  {f.money(v)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Card>
  );
}

function Amounts({ qty, amount }: { qty: string; amount: string }) {
  return (
    <div className="tabular-nums">
      <div className="font-medium text-slate-900">{qty}</div>
      <div className="text-xs text-slate-500">{amount}</div>
    </div>
  );
}
