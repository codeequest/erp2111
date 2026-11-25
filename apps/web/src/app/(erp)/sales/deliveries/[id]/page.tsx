'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FileDown, Undo2 } from 'lucide-react';
import type { DnDetail, DnLine, Paginated, RetListItem } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  PageHeader,
  Spinner,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useLocale, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InfoRow } from '@/components/sales/shared';
import { SalesStatusBadge, linkClass, useDeliveryError, useUnitLabel } from '@/components/deliveries/ui';

export default function DeliveryNotePage() {
  const t = useT('deliveries');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const toast = useToast();
  const errorText = useDeliveryError();
  const unitLabel = useUnitLabel();
  const { can } = useAuth();
  const { id } = useParams<{ id: string }>();
  const [dn, setDn] = useState<DnDetail | null>(null);
  const [returns, setReturns] = useState<RetListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<DnDetail>(`/sales/deliveries/${id}`)
      .then((d) => {
        setDn(d);
        return api<Paginated<RetListItem>>(`/sales/returns?salesOrderId=${d.salesOrder.id}&pageSize=50`)
          .then((r) => setReturns(r.items))
          .catch(() => setReturns([]));
      })
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  async function downloadPdf() {
    if (!dn) return;
    setDownloading(true);
    try {
      await apiDownload(`/sales/deliveries/${dn.id}/pdf?lang=${locale}`, `${dn.number}.pdf`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setDownloading(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="sales"
          breadcrumbs={[{ label: t('deliveries.title'), href: '/sales/deliveries' }]}
          title={t('deliveries.title')}
        />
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
  if (!dn) return <Spinner label={tc('labels.loading')} />;

  const showCost = dn.costTotal != null;
  const orderStatus = dn.salesOrder.status;
  const canReturn =
    can('sales.return.create') && (orderStatus === 'PARTIALLY_DELIVERED' || orderStatus === 'DELIVERED');

  const columns: DataTableColumn<DnLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', className: 'hidden sm:table-cell', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('deliveries.lines.product'),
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
      key: 'unit',
      header: t('deliveries.lines.unit'),
      className: 'hidden sm:table-cell',
      cell: (l) => <span dir="ltr">{unitLabel(l.unit, l.unitFactor)}</span>,
    },
    {
      key: 'qty',
      header: t('deliveries.lines.quantity'),
      align: 'end',
      cell: (l) => <span className="font-medium tabular-nums">{f.qty(l.quantity)}</span>,
    },
    {
      key: 'base',
      header: t('deliveries.lines.baseQty'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => (
        <span className="tabular-nums whitespace-nowrap">
          {f.qty(l.baseQuantity)} <span dir="ltr" className="text-xs text-slate-500">{l.baseUnit.code}</span>
        </span>
      ),
    },
    ...(showCost
      ? [
          {
            key: 'cost',
            header: t('deliveries.lines.unitCost'),
            align: 'end' as const,
            className: 'hidden lg:table-cell',
            cell: (l: DnLine) => <span className="tabular-nums">{l.unitCost == null ? '—' : f.money(l.unitCost)}</span>,
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[
          { label: t('deliveries.title'), href: '/sales/deliveries' },
          { label: dn.number, ltr: true },
        ]}
        title={dn.number}
        titleLtr
        status={<SalesStatusBadge status={orderStatus} />}
        subtitle={
          <>
            <bdi>{dn.customer.name}</bdi> · <bdi>{f.date(dn.deliveredAt)}</bdi>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon={FileDown} onClick={downloadPdf} loading={downloading}>
              {t('deliveries.detail.pdf')}
            </Button>
            {canReturn && (
              <Button
                variant="secondary"
                icon={Undo2}
                iconClassName="rtl:rotate-180"
                href={`/sales/returns/new?salesOrderId=${dn.salesOrder.id}`}
              >
                {t('deliveries.detail.newReturn')}
              </Button>
            )}
          </>
        }
      />

      <Alert tone="info">{t('deliveries.detail.locked')}</Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('deliveries.sections.lines')} />
          <DataTable caption={t('deliveries.sections.lines')} columns={columns} rows={dn.lines} rowKey={(l) => l.id} />
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t('deliveries.sections.info')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('deliveries.fields.salesOrder')}>
                  <Link href={`/sales/orders/${dn.salesOrder.id}`} className={linkClass}>
                    <span dir="ltr">{dn.salesOrder.number}</span>
                  </Link>
                </InfoRow>
                <InfoRow label={t('deliveries.fields.warehouse')}>
                  <bdi dir="ltr">{dn.warehouse.code}</bdi> — <bdi>{dn.warehouse.name}</bdi>
                </InfoRow>
                <InfoRow label={t('deliveries.fields.deliveredAt')}>{f.date(dn.deliveredAt)}</InfoRow>
                <InfoRow label={t('deliveries.fields.createdBy')}>
                  <bdi>{dn.createdBy.fullName}</bdi> · <bdi>{f.dateTime(dn.createdAt)}</bdi>
                </InfoRow>
                {showCost && (
                  <InfoRow label={t('deliveries.fields.costTotal')} strong>
                    {f.money(dn.costTotal)}
                  </InfoRow>
                )}
              </dl>
              {dn.notes && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{dn.notes}</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('deliveries.sections.customer')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('deliveries.fields.customer')}>
                  <Link href={`/sales/customers/${dn.customer.id}`} className={linkClass}>
                    {dn.customer.name}
                  </Link>
                </InfoRow>
                {dn.customer.address && (
                  <InfoRow label={t('deliveries.fields.address')}>
                    <span className="whitespace-pre-line">{dn.customer.address}</span>
                  </InfoRow>
                )}
                {dn.customer.phone && (
                  <InfoRow label={t('deliveries.fields.phone')}>
                    <span dir="ltr">{dn.customer.phone}</span>
                  </InfoRow>
                )}
                {dn.customer.email && (
                  <InfoRow label={t('deliveries.fields.email')}>
                    <span dir="ltr" className="break-all">{dn.customer.email}</span>
                  </InfoRow>
                )}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('deliveries.sections.returns')} />
            <CardBody>
              {returns === null ? (
                <Spinner label={tc('labels.loading')} />
              ) : returns.length === 0 ? (
                <p className="text-sm text-slate-500">{t('deliveries.detail.noReturns')}</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {returns.map((r) => (
                    <li key={r.id} className="flex justify-between gap-3">
                      <Link href={`/sales/returns/${r.id}`} className={linkClass}>
                        <span dir="ltr">{r.number}</span>
                      </Link>
                      <span className="text-slate-500">{f.date(r.returnedAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
