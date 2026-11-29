'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Ban, CheckCircle2, FileDown, PackageCheck, Pencil, ReceiptText } from 'lucide-react';
import type { PoDetail, PoLine } from '@erp/shared';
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
import { useFormat, useLocale, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { TotalRow } from '@/components/purchasing/po-form';
import { linkClass, PoStatusBadge, usePurchasingError } from '@/components/purchasing/ui';
import { ThreeWayCard } from '@/components/receiving/three-way-card';

export default function PurchaseOrderPage() {
  const t = useT('purchasing');
  const tr = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const toast = useToast();
  const errorText = usePurchasingError();
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can('purchasing.order.write');
  const canConfirm = can('purchasing.order.confirm');
  const canSeeSupplier = can('purchasing.supplier.read');
  const canReceive = can('purchasing.receipt.create');
  const canBill = can('invoicing.bill.write');

  const [po, setPo] = useState<PoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'confirm' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    api<PoDetail>(`/purchasing/orders/${id}`)
      .then((p) => {
        setPo(p);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  async function run(action: 'confirm' | 'cancel') {
    if (!po) return;
    setBusy(true);
    try {
      const updated = await api<PoDetail>(`/purchasing/orders/${po.id}/${action}`, { method: 'POST' });
      setPo(updated);
      toast.success(action === 'confirm' ? t('orders.confirmed') : t('orders.cancelled'));
      setDialog(null);
    } catch (e) {
      toast.error(errorText(e));
      setDialog(null);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!po) return;
    setDownloading(true);
    try {
      await apiDownload(`/purchasing/orders/${po.id}/pdf?lang=${locale}&download=1`, `${po.number}.pdf`);
    } catch (e) {
      toast.error(t('orders.pdfFailed'), errorText(e));
    } finally {
      setDownloading(false);
    }
  }

  if (error && !po) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="purchasing"
          breadcrumbs={[{ label: t('orders.title'), href: '/purchasing/orders' }]}
          title={t('orders.title')}
        />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!po) return <Spinner label={tc('labels.loading')} />;

  const showReceived = po.status === 'PARTIALLY_RECEIVED' || po.status === 'RECEIVED';
  const columns: DataTableColumn<PoLine>[] = [
    { key: 'no', header: '#', align: 'end', width: '3rem', cell: (l) => <span className="tabular-nums">{l.lineNo}</span> },
    {
      key: 'product',
      header: t('orders.lines.product'),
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
      header: t('orders.lines.unit'),
      cell: (l) =>
        l.unitFactor === '1' || Number(l.unitFactor) === 1
          ? l.unit.code
          : t('orders.lines.packOf', { unit: l.unit.code, factor: f.qty(l.unitFactor) }),
    },
    { key: 'qty', header: t('orders.lines.qty'), align: 'end', cell: (l) => f.qty(l.quantity) },
    ...(showReceived
      ? [{ key: 'received', header: t('orders.lines.received'), align: 'end' as const, cell: (l: PoLine) => f.qty(l.receivedQty) }]
      : []),
    { key: 'price', header: t('orders.lines.unitPrice'), align: 'end', cell: (l) => f.money(l.unitPrice) },
    {
      key: 'disc',
      header: t('orders.lines.discount'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => (Number(l.discountPct) > 0 ? f.number(l.discountPct) : '—'),
    },
    {
      key: 'tax',
      header: t('orders.lines.tax'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (l) => f.number(l.taxRate),
    },
    {
      key: 'amount',
      header: t('orders.lines.amount'),
      align: 'end',
      cell: (l) => <span className="font-medium">{f.money(l.lineSubtotal)}</span>,
    },
  ];

  const info: [string, React.ReactNode][] = [
    [
      t('orders.fields.supplier'),
      canSeeSupplier ? (
        <Link href={`/purchasing/suppliers/${po.supplier.id}`} className={linkClass}>
          {po.supplier.name}
        </Link>
      ) : (
        po.supplier.name
      ),
    ],
    [t('orders.fields.orderDate'), f.date(po.orderDate)],
    [t('orders.fields.expectedDate'), f.date(po.expectedDate)],
    [t('orders.fields.warehouse'), `${po.warehouse.code} — ${po.warehouse.name}`],
    [t('orders.createdBy'), `${po.createdBy.fullName} · ${f.dateTime(po.createdAt)}`],
    ...(po.confirmedAt ? ([[t('orders.confirmedAt'), f.dateTime(po.confirmedAt)]] as [string, string][]) : []),
    [t('orders.fields.notes'), po.notes ?? '—'],
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[
          { label: t('orders.title'), href: '/purchasing/orders' },
          { label: po.number, ltr: true },
        ]}
        title={po.number}
        titleLtr
        subtitle={po.supplier.name}
        status={<PoStatusBadge status={po.status} />}
        actions={
          <>
            <Button variant="secondary" icon={FileDown} loading={downloading} onClick={downloadPdf}>
              {t('orders.actions.pdf')}
            </Button>
            {canWrite && po.canEdit && (
              <Button variant="secondary" icon={Pencil} href={`/purchasing/orders/${po.id}/edit`}>
                {t('orders.actions.edit')}
              </Button>
            )}
            {canConfirm && po.canCancel && (
              <Button variant="secondary" icon={Ban} onClick={() => setDialog('cancel')}>
                {t('orders.actions.cancel')}
              </Button>
            )}
            {canBill && (po.status === 'PARTIALLY_RECEIVED' || po.status === 'RECEIVED') && (
              <Button variant="secondary" icon={ReceiptText} href={`/invoicing/bills/new?purchaseOrderId=${po.id}`}>
                {tr('po.createBill')}
              </Button>
            )}
            {canReceive && (po.status === 'CONFIRMED' || po.status === 'PARTIALLY_RECEIVED') && (
              <Button icon={PackageCheck} href={`/purchasing/receipts/new?purchaseOrderId=${po.id}`}>
                {tr('po.receive')}
              </Button>
            )}
            {canConfirm && po.canConfirm && (
              <Button icon={CheckCircle2} onClick={() => setDialog('confirm')}>
                {t('orders.actions.confirm')}
              </Button>
            )}
          </>
        }
      />

      {po.status === 'CANCELLED' && <Alert tone="warning">{t('orders.cancelledAlert')}</Alert>}
      {(po.status === 'CONFIRMED' || po.status === 'PARTIALLY_RECEIVED') && (
        <Alert tone="info">{t('orders.lockedAlert')}</Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="overflow-hidden">
            <CardHeader title={t('orders.sections.lines')} />
            <DataTable caption={t('orders.sections.lines')} columns={columns} rows={po.lines} rowKey={(l) => l.id} />
          </Card>
          {po.status !== 'DRAFT' && po.status !== 'CANCELLED' && (
            <ThreeWayCard purchaseOrderId={po.id} reloadKey={po.updatedAt} />
          )}
          <Card>
            <CardHeader title={t('orders.receipts')} />
            <CardBody>
              {po.receipts.length === 0 ? (
                <p className="text-sm text-slate-500">{t('orders.noReceipts')}</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {po.receipts.map((r) => (
                    <li key={r.id} className="flex flex-wrap justify-between gap-2">
                      <Link href={`/purchasing/receipts/${r.id}`} className={linkClass}>
                        <span dir="ltr">{r.number}</span>
                      </Link>
                      <span className="text-slate-500">
                        {f.dateTime(r.receivedAt)} · <span dir="ltr">{r.warehouse.code}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title={t('orders.sections.totals')} />
            <CardBody>
              <dl className="space-y-2 text-sm">
                <TotalRow label={t('orders.totals.subtotal')} value={f.money(po.subtotal)} />
                {Number(po.discountTotal) > 0 && (
                  <TotalRow label={t('orders.totals.discount')} value={f.money(po.discountTotal)} />
                )}
                <TotalRow label={t('orders.totals.tax')} value={f.money(po.taxTotal)} />
                <TotalRow label={t('orders.totals.total')} value={f.money(po.total)} strong />
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('orders.sections.info')} />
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

      <ConfirmDialog
        open={dialog === 'confirm'}
        onClose={() => setDialog(null)}
        onConfirm={() => run('confirm')}
        title={tc('confirm.confirmDocumentTitle', { name: po.number })}
        message={t('orders.confirmBody')}
        confirmLabel={t('orders.actions.confirm')}
        loading={busy}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        onConfirm={() => run('cancel')}
        title={tc('confirm.cancelDocumentTitle', { name: po.number })}
        message={t('orders.cancelBody')}
        confirmLabel={t('orders.actions.cancel')}
        danger
        loading={busy}
      />
    </div>
  );
}
