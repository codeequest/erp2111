'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Ban, Banknote, CheckCircle2, Pencil } from 'lucide-react';
import type { BillDetail, BillLine } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  PageHeader,
  Spinner,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { TotalRow } from '@/components/purchasing/po-form';
import { ThreeWayCard } from '@/components/receiving/three-way-card';
import {
  BillStatusBadge,
  linkClass,
  useBillNumber,
  useReceivingError,
  useUnitLabel,
} from '@/components/receiving/ui';

export default function BillPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useReceivingError();
  const unitLabel = useUnitLabel();
  const billNumber = useBillNumber();
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can('invoicing.bill.write');
  const canSeePo = can('purchasing.order.read');

  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'post' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<BillDetail>(`/invoicing/bills/${id}`)
      .then((b) => {
        setBill(b);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  async function run(action: 'post' | 'cancel') {
    if (!bill) return;
    setBusy(true);
    try {
      const updated = await api<BillDetail>(`/invoicing/bills/${bill.id}/${action}`, { method: 'POST' });
      setBill(updated);
      toast.success(action === 'post' ? t('bills.posted', { number: updated.number ?? '' }) : t('bills.cancelled'));
    } catch (e) {
      toast.error(errorText(e));
      load();
    } finally {
      setDialog(null);
      setBusy(false);
    }
  }

  if (error && !bill) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="invoicing"
          breadcrumbs={[{ label: t('bills.title'), href: '/invoicing/bills' }]}
          title={t('bills.title')}
        />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!bill) return <Spinner label={tc('labels.loading')} />;

  const columns: DataTableColumn<BillLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('bills.lines.product'),
      cell: (l) => (
        <div>
          <div className="font-medium text-slate-900">{l.description}</div>
          {l.product && (
            <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
              {l.product.sku}
            </div>
          )}
          {l.unit && <div className="text-xs text-slate-500">{unitLabel(l.unit, l.unitFactor)}</div>}
        </div>
      ),
    },
    { key: 'qty', header: t('bills.lines.qty'), align: 'end', cell: (l) => <span className="tabular-nums">{f.qty(l.quantity)}</span> },
    {
      key: 'price',
      header: t('bills.lines.unitPrice'),
      align: 'end',
      cell: (l) => <span className="tabular-nums">{f.money(l.unitPrice)}</span>,
    },
    {
      key: 'disc',
      header: t('bills.lines.discount'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => (Number(l.discountPct) > 0 ? f.number(l.discountPct) : '—'),
    },
    {
      key: 'tax',
      header: t('bills.lines.tax'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => `${f.number(l.taxRate)} %`,
    },
    {
      key: 'amount',
      header: t('bills.lines.amount'),
      align: 'end',
      cell: (l) => <span className="font-medium tabular-nums">{f.money(l.lineSubtotal)}</span>,
    },
  ];

  const info: [string, React.ReactNode][] = [
    [t('bills.fields.supplier'), bill.supplier.name],
    [t('bills.fields.supplierRef'), bill.supplierRef ? <span dir="ltr">{bill.supplierRef}</span> : '—'],
    [
      t('bills.fields.purchaseOrder'),
      bill.purchaseOrder ? (
        canSeePo ? (
          <Link href={`/purchasing/orders/${bill.purchaseOrder.id}`} className={linkClass}>
            <span dir="ltr">{bill.purchaseOrder.number}</span>
          </Link>
        ) : (
          <span dir="ltr">{bill.purchaseOrder.number}</span>
        )
      ) : (
        '—'
      ),
    ],
    [t('bills.fields.issueDate'), f.date(bill.issueDate)],
    [t('bills.fields.dueDate'), f.date(bill.dueDate)],
    [t('bills.fields.createdBy'), `${bill.createdBy.fullName} · ${f.dateTime(bill.createdAt)}`],
    ...(bill.postedAt ? ([[t('bills.fields.postedAt'), f.dateTime(bill.postedAt)]] as [string, string][]) : []),
    [t('bills.fields.notes'), bill.notes ?? '—'],
  ];

  const title = billNumber(bill.number);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[
          { label: t('bills.title'), href: '/invoicing/bills' },
          { label: title, ltr: !!bill.number },
        ]}
        title={title}
        titleLtr={!!bill.number}
        subtitle={bill.supplier.name}
        status={<BillStatusBadge status={bill.status} />}
        actions={
          <>
            {(bill.status === 'POSTED' || bill.status === 'PARTIALLY_PAID') && Number(bill.balance) > 0 && can('invoicing.payment.record') && (
              <Button
                icon={Banknote}
                href={`/invoicing/payments/new?direction=OUT&partner=${encodeURIComponent(bill.supplier.code)}&doc=${bill.id}`}
              >
                {t('bills.actions.recordPayment')}
              </Button>
            )}
            {canWrite && (
            <>
              {bill.canEdit && (
                <Button variant="secondary" icon={Pencil} href={`/invoicing/bills/${bill.id}/edit`}>
                  {t('bills.actions.edit')}
                </Button>
              )}
              {bill.canCancel && (
                <Button variant="secondary" icon={Ban} onClick={() => setDialog('cancel')}>
                  {t('bills.actions.cancel')}
                </Button>
              )}
              {bill.canPost && (
                <Button icon={CheckCircle2} onClick={() => setDialog('post')}>
                  {t('bills.actions.post')}
                </Button>
              )}
            </>
            )}
          </>
        }
      />

      {bill.status === 'DRAFT' && <Alert tone="info">{t('bills.draftAlert')}</Alert>}
      {bill.status === 'CANCELLED' && <Alert tone="warning">{t('bills.cancelledAlert')}</Alert>}
      {(bill.status === 'POSTED' || bill.status === 'PARTIALLY_PAID' || bill.status === 'PAID') && (
        <Alert tone="info">{t('bills.lockedAlert')}</Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader title={t('bills.sections.lines')} />
            <DataTable caption={t('bills.sections.lines')} columns={columns} rows={bill.lines} rowKey={(l) => l.id} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title={t('bills.sections.totals')} />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <TotalRow label={t('bills.totals.subtotal')} value={f.money(bill.subtotal)} />
                {Number(bill.discountTotal) > 0 && (
                  <TotalRow label={t('bills.totals.discount')} value={f.money(bill.discountTotal)} />
                )}
                <TotalRow label={t('bills.totals.tax')} value={f.money(bill.taxTotal)} />
                <TotalRow label={t('bills.totals.total')} value={f.currency(bill.total, bill.currency)} strong />
                {bill.status !== 'DRAFT' && bill.status !== 'CANCELLED' && (
                  <>
                    <TotalRow label={t('bills.totals.paid')} value={f.money(bill.amountPaid)} />
                    <TotalRow label={t('bills.totals.balance')} value={f.currency(bill.balance, bill.currency)} />
                  </>
                )}
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('bills.sections.info')} />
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

      {bill.threeWay && <ThreeWayCard data={bill.threeWay} />}

      <ConfirmDialog
        open={dialog === 'post'}
        onClose={() => setDialog(null)}
        onConfirm={() => run('post')}
        title={t('bills.postTitle')}
        message={t('bills.postBody')}
        confirmLabel={t('bills.actions.post')}
        loading={busy}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        onConfirm={() => run('cancel')}
        title={tc('confirm.cancelDocumentTitle', { name: title })}
        message={t('bills.cancelBody')}
        confirmLabel={t('bills.actions.cancel')}
        danger
        loading={busy}
      />
    </div>
  );
}
