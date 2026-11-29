'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { RetDetail, RetLine } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  PageHeader,
  Spinner,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InfoRow } from '@/components/sales/shared';
import { SalesStatusBadge, linkClass, useDeliveryError, useUnitLabel } from '@/components/deliveries/ui';

export default function CustomerReturnPage() {
  const t = useT('deliveries');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useDeliveryError();
  const unitLabel = useUnitLabel();
  const { can } = useAuth();
  const { id } = useParams<{ id: string }>();
  const [ret, setRet] = useState<RetDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<RetDetail>(`/sales/returns/${id}`)
      .then(setRet)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="sales" breadcrumbs={[{ label: t('returns.title'), href: '/sales/returns' }]} title={t('returns.title')} />
        <Alert
          tone="error"
          action={
            <Button variant="secondary" size="sm" onClick={load}>
              {tc('actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      </div>
    );
  }
  if (!ret) return <Spinner label={tc('labels.loading')} />;

  const canSeeInvoices = can('invoicing.invoice.read');

  const columns: DataTableColumn<RetLine>[] = [
    {
      key: 'product',
      header: t('returns.lines.product'),
      cell: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku}
          </div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: t('returns.lines.quantity'),
      align: 'end',
      cell: (l) => (
        <span className="font-medium tabular-nums whitespace-nowrap">
          {f.qty(l.quantity)} <span dir="ltr" className="text-xs font-normal text-slate-500">{unitLabel(l.unit, l.unitFactor)}</span>
        </span>
      ),
    },
    {
      key: 'base',
      header: t('returns.lines.baseQty'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => (
        <span className="tabular-nums whitespace-nowrap">
          {f.qty(l.baseQuantity)} <span dir="ltr" className="text-xs text-slate-500">{l.baseUnit.code}</span>
        </span>
      ),
    },
    {
      key: 'price',
      header: t('returns.lines.unitPrice'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (l) => <span className="tabular-nums">{f.money(l.unitPrice)}</span>,
    },
    {
      key: 'tax',
      header: t('returns.lines.taxRate'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (l) => <span className="tabular-nums">{f.number(l.taxRate)}</span>,
    },
    {
      key: 'total',
      header: t('returns.lines.lineTotal'),
      align: 'end',
      cell: (l) => <span className="font-medium tabular-nums">{f.money(l.lineTotal)}</span>,
    },
  ];

  const credit = ret.creditNote;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[
          { label: t('returns.title'), href: '/sales/returns' },
          { label: ret.number, ltr: true },
        ]}
        title={ret.number}
        titleLtr
        status={ret.salesOrder ? <SalesStatusBadge status={ret.salesOrder.status} /> : undefined}
        subtitle={
          <>
            <bdi>{ret.customer.name}</bdi> · <bdi>{f.date(ret.returnedAt)}</bdi>
          </>
        }
      />

      <Alert tone="info">{t('returns.detail.locked')}</Alert>
      {credit && credit.status === 'DRAFT' && <Alert tone="warning">{t('returns.detail.creditDraft')}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('returns.sections.lines')} />
          <DataTable caption={t('returns.sections.lines')} columns={columns} rows={ret.lines} rowKey={(l) => l.id} />
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t('returns.sections.totals')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('returns.fields.subtotal')}>{f.money(ret.subtotal)}</InfoRow>
                <InfoRow label={t('returns.fields.tax')}>{f.money(ret.taxTotal)}</InfoRow>
                <InfoRow label={t('returns.fields.total')} strong>
                  {f.money(ret.total)}
                </InfoRow>
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('returns.sections.info')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                {ret.salesOrder && (
                  <InfoRow label={t('returns.fields.salesOrder')}>
                    <Link href={`/sales/orders/${ret.salesOrder.id}`} className={linkClass}>
                      <span dir="ltr">{ret.salesOrder.number}</span>
                    </Link>
                  </InfoRow>
                )}
                <InfoRow label={t('returns.fields.customer')}>
                  <Link href={`/sales/customers/${ret.customer.id}`} className={linkClass}>
                    {ret.customer.name}
                  </Link>
                </InfoRow>
                <InfoRow label={t('returns.fields.warehouse')}>
                  <bdi dir="ltr">{ret.warehouse.code}</bdi> — <bdi>{ret.warehouse.name}</bdi>
                </InfoRow>
                <InfoRow label={t('returns.fields.creditNote')}>
                  {credit ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      {canSeeInvoices ? (
                        <Link href={`/invoicing/invoices/${credit.id}`} className={linkClass}>
                          <span dir="ltr">{credit.number}</span>
                        </Link>
                      ) : (
                        <span dir="ltr">{credit.number}</span>
                      )}
                      <StatusBadge status={credit.status} />
                      <bdi className="tabular-nums">{f.money(credit.total)}</bdi>
                    </span>
                  ) : (
                    <span className="text-slate-500">{t('returns.fields.noCreditNote')}</span>
                  )}
                </InfoRow>
                <InfoRow label={t('returns.fields.createdBy')}>
                  <bdi>{ret.createdBy.fullName}</bdi> · <bdi>{f.dateTime(ret.createdAt)}</bdi>
                </InfoRow>
              </dl>
              {ret.reason && (
                <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  <div className="mb-1 text-xs font-medium text-slate-500">{t('returns.fields.reason')}</div>
                  <p className="whitespace-pre-line">{ret.reason}</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
