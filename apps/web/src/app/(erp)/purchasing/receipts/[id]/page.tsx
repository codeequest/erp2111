'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { GrDetail, GrLine } from '@erp/shared';
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  PageHeader,
  Spinner,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { linkClass, useReceivingError, useUnitLabel } from '@/components/receiving/ui';
import { PoStatusBadge } from '@/components/purchasing/ui';

export default function GoodsReceiptPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useReceivingError();
  const unitLabel = useUnitLabel();
  const { id } = useParams<{ id: string }>();
  const [gr, setGr] = useState<GrDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<GrDetail>(`/purchasing/receipts/${id}`)
      .then(setGr)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="purchasing"
          breadcrumbs={[{ label: t('receipts.title'), href: '/purchasing/receipts' }]}
          title={t('receipts.title')}
        />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!gr) return <Spinner label={tc('labels.loading')} />;

  const columns: DataTableColumn<GrLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('receipts.lines.product'),
      cell: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.product.name}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
            {l.product.sku}
          </div>
        </div>
      ),
    },
    { key: 'unit', header: t('receipts.lines.unit'), cell: (l) => <span dir="ltr">{unitLabel(l.unit, l.unitFactor)}</span> },
    { key: 'qty', header: t('receipts.lines.quantity'), align: 'end', cell: (l) => <span className="tabular-nums">{f.qty(l.quantity)}</span> },
    {
      key: 'base',
      header: t('receipts.lines.baseQty'),
      align: 'end',
      cell: (l) => (
        <span className="tabular-nums">
          {f.qty(l.baseQuantity)} <span dir="ltr" className="text-xs text-slate-500">{l.baseUnit.code}</span>
        </span>
      ),
    },
    {
      key: 'cost',
      header: t('receipts.lines.unitCost'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => <span className="tabular-nums">{f.money(l.unitCost)}</span>,
    },
    {
      key: 'value',
      header: t('receipts.lines.value'),
      align: 'end',
      cell: (l) => <span className="font-medium tabular-nums">{f.money(l.lineValue)}</span>,
    },
  ];

  const info: [string, React.ReactNode][] = [
    [
      t('receipts.fields.purchaseOrder'),
      <span key="po" className="inline-flex flex-wrap items-center gap-2">
        <Link href={`/purchasing/orders/${gr.purchaseOrder.id}`} className={linkClass}>
          <span dir="ltr">{gr.purchaseOrder.number}</span>
        </Link>
        <PoStatusBadge status={gr.purchaseOrder.status} />
      </span>,
    ],
    [t('receipts.fields.supplier'), gr.supplier.name],
    [t('receipts.fields.warehouse'), `${gr.warehouse.code} — ${gr.warehouse.name}`],
    [t('receipts.fields.receivedAt'), f.dateTime(gr.receivedAt)],
    [t('receipts.fields.createdBy'), `${gr.createdBy.fullName} · ${f.dateTime(gr.createdAt)}`],
    [t('receipts.fields.value'), <strong key="v" className="tabular-nums">{f.money(gr.totalValue)}</strong>],
    [t('receipts.fields.notes'), gr.notes ?? '—'],
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[
          { label: t('receipts.title'), href: '/purchasing/receipts' },
          { label: gr.number, ltr: true },
        ]}
        title={gr.number}
        titleLtr
        subtitle={gr.supplier.name}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('receipts.sections.lines')} />
          <DataTable caption={t('receipts.sections.lines')} columns={columns} rows={gr.lines} rowKey={(l) => l.id} />
        </Card>
        <Card>
          <CardHeader title={t('receipts.sections.info')} />
          <CardBody>
            <dl className="space-y-3 text-sm">
              {info.map(([label, value]) => (
                <div key={label} className="grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="col-span-2 break-words whitespace-pre-line text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
