'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Ban, CheckCircle2, FileDown, Pencil, Receipt, Truck, Undo2 } from 'lucide-react';
import type { SalesConfirmError, SalesOrderDetail } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  Modal,
  PageHeader,
  Spinner,
  useToast,
} from '@/components/ui';
import { useFormat, useLocale, useT } from '@/i18n';
import { ApiRequestError, api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InfoRow, SalesStatusBadge, marginClass, useSalesError } from './shared';

type Mode = 'quotation' | 'order';

export function OrderDetailView({ id, mode }: { id: string; mode: Mode }) {
  const t = useT('sales');
  const ti = useT('invoicing');
  const td = useT('deliveries');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const toast = useToast();
  const router = useRouter();
  const errorText = useSalesError();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');

  const [order, setOrder] = useState<SalesOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'confirm' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<SalesConfirmError | null>(null);
  const [override, setOverride] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(() => {
    api<SalesOrderDetail>(`/sales/orders/${id}`)
      .then((o) => {
        setOrder(o);
        // A quotation URL showing a confirmed order (or the reverse) moves to the right page.
        const confirmed = o.confirmedAt != null;
        if (confirmed && mode === 'quotation') router.replace(`/sales/orders/${o.id}`);
        if (!confirmed && mode === 'order') router.replace(`/sales/quotations/${o.id}`);
      })
      .catch((e) => setError(errorText(e)));
  }, [id, mode, router, errorText]);

  useEffect(load, [load]);

  async function confirm(withOverride: boolean) {
    setBusy(true);
    try {
      const o = await api<SalesOrderDetail>(`/sales/orders/${id}/confirm`, {
        method: 'POST',
        body: JSON.stringify(withOverride ? { override: true } : {}),
      });
      setDialog(null);
      setConfirmError(null);
      toast.success(t('detail.confirmed', { number: o.number }));
      router.push(`/sales/orders/${o.id}`);
    } catch (e) {
      const body = e instanceof ApiRequestError ? (e.body as unknown as SalesConfirmError | undefined) : undefined;
      if (e instanceof ApiRequestError && e.status === 409 && body && 'code' in body) {
        setDialog(null);
        setOverride(false);
        setConfirmError(body);
      } else {
        toast.error(errorText(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      setOrder(await api<SalesOrderDetail>(`/sales/orders/${id}/cancel`, { method: 'POST' }));
      setDialog(null);
      toast.success(t('detail.cancelled'));
    } catch (e) {
      toast.error(errorText(e, t('errors.notEditable')));
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!order) return;
    setDownloading(true);
    try {
      await apiDownload(`/sales/orders/${id}/pdf?lang=${locale}`, `${order.number}.pdf`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setDownloading(false);
    }
  }

  const listHref = mode === 'quotation' ? '/sales/quotations' : '/sales/orders';
  const listLabel = mode === 'quotation' ? t('quotations.title') : t('orders.title');

  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="sales" breadcrumbs={[{ label: listLabel, href: listHref }]} title={listLabel} />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!order) return <Spinner label={tc('labels.loading')} />;

  const isQuotation = !order.confirmedAt;
  const credit = confirmError?.code === 'CREDIT_LIMIT_EXCEEDED' ? confirmError : null;
  const stock = confirmError?.code === 'INSUFFICIENT_STOCK' ? confirmError : null;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: listLabel, href: listHref }, { label: order.number, ltr: true }]}
        title={order.number}
        titleLtr
        status={<SalesStatusBadge status={order.status} />}
        subtitle={
          <>
            <bdi>
              <Link href={`/sales/customers/${order.customer.id}`} className="font-medium text-slate-700 hover:text-mod-sales-strong hover:underline">
                {order.customer.name}
              </Link>
            </bdi>
            {' · '}
            <bdi>{f.date(order.orderDate)}</bdi>
            {order.confirmedAt && order.quotationNo && <> · {t('detail.fromQuotation', { number: order.quotationNo })}</>}
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon={FileDown} onClick={downloadPdf} loading={downloading}>
              {t('detail.pdf')}
            </Button>
            {order.can.cancel && (
              <Button variant="secondary" icon={Ban} onClick={() => setDialog('cancel')}>
                {isQuotation ? t('detail.cancelQuotation') : t('detail.cancelOrder')}
              </Button>
            )}
            {(order.status === 'CONFIRMED' || order.status === 'PARTIALLY_DELIVERED') && can('sales.delivery.create') && (
              <Button variant="secondary" icon={Truck} href={`/sales/deliveries/new?salesOrderId=${order.id}`}>
                {td('deliveries.new')}
              </Button>
            )}
            {(order.status === 'PARTIALLY_DELIVERED' || order.status === 'DELIVERED') && can('sales.return.create') && (
              <Button variant="secondary" icon={Undo2} href={`/sales/returns/new?salesOrderId=${order.id}`}>
                {td('returns.new')}
              </Button>
            )}
            {order.confirmedAt && order.status !== 'CANCELLED' && can('invoicing.invoice.write') && (
              <Button variant="secondary" icon={Receipt} href={`/invoicing/invoices/new?salesOrderId=${order.id}`}>
                {ti('invoices.invoiceOrder')}
              </Button>
            )}
            {order.can.edit && (
              <Button variant="secondary" icon={Pencil} href={`/sales/quotations/${order.id}/edit`}>
                {tc('actions.edit')}
              </Button>
            )}
            {order.can.confirm && (
              <Button icon={CheckCircle2} onClick={() => setDialog('confirm')}>
                {t('detail.confirm')}
              </Button>
            )}
          </>
        }
      />

      {order.status === 'CANCELLED' && <Alert tone="warning">{t('detail.cancelledInfo')}</Alert>}
      {order.confirmedAt && order.status !== 'CANCELLED' && <Alert tone="info">{t('detail.locked')}</Alert>}
      {order.creditOverride && <Alert tone="warning">{t('detail.creditOverride')}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('detail.linesTab')} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase tracking-wide rtl:normal-case rtl:tracking-normal">
                <tr>
                  <th className="h-10 px-4 text-start">{t('form.product')}</th>
                  <th className="h-10 px-3 text-end">{t('form.quantity')}</th>
                  <th className="hidden h-10 px-3 text-end sm:table-cell">{t('form.unitPrice')}</th>
                  <th className="hidden h-10 px-3 text-end md:table-cell">{t('form.discountPct')}</th>
                  <th className="hidden h-10 px-3 text-end md:table-cell">{t('form.taxRate')}</th>
                  {!isQuotation && <th className="hidden h-10 px-3 text-end lg:table-cell">{t('detail.delivered')}</th>}
                  {canSeeCost && <th className="hidden h-10 px-3 text-end lg:table-cell">{t('detail.lineMargin')}</th>}
                  <th className="h-10 px-4 text-end">{t('form.lineTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((l) => (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{l.product.name}</div>
                      <div dir="ltr" className="text-start text-xs text-slate-500">
                        {l.product.sku}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-end tabular-nums whitespace-nowrap">
                      {f.qty(l.quantity)} <span dir="ltr" className="text-xs text-slate-500">{l.unit.code}</span>
                    </td>
                    <td className="hidden px-3 py-3 text-end tabular-nums sm:table-cell">{f.money(l.unitPrice)}</td>
                    <td className="hidden px-3 py-3 text-end tabular-nums md:table-cell">{Number(l.discountPct) ? f.number(l.discountPct) : '—'}</td>
                    <td className="hidden px-3 py-3 text-end tabular-nums md:table-cell">{f.number(l.taxRate)}</td>
                    {!isQuotation && <td className="hidden px-3 py-3 text-end tabular-nums lg:table-cell">{f.qty(l.deliveredQty)}</td>}
                    {canSeeCost && (
                      <td className={clsx('hidden px-3 py-3 text-end tabular-nums lg:table-cell', marginClass(l.marginPercent))}>
                        {f.money(l.margin)}
                        <div className="text-xs">{l.marginPercent == null ? '—' : f.percent(l.marginPercent, true)}</div>
                      </td>
                    )}
                    <td className="px-4 py-3 text-end font-medium text-slate-900 tabular-nums">{f.money(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t('detail.totals')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                {/* Gross before any discount, so that gross - discounts = total excl. tax */}
                <InfoRow label={tc('labels.subtotal')}>
                  {f.money((Math.round((Number(order.netTotal) + Number(order.discountTotal)) * 100) / 100).toFixed(2))}
                </InfoRow>
                {Number(order.discountTotal) > 0 && (
                  <InfoRow label={t('detail.discount')}>−{f.money(order.discountTotal)}</InfoRow>
                )}
                <InfoRow label={t('detail.net')}>{f.money(order.netTotal)}</InfoRow>
                <InfoRow label={t('detail.tax')}>{f.money(order.taxTotal)}</InfoRow>
                <InfoRow label={t('detail.total')} strong>
                  {f.money(order.total)}
                </InfoRow>
                {canSeeCost && order.costTotal != null && (
                  <>
                    <InfoRow label={t('detail.cost')}>{f.money(order.costTotal)}</InfoRow>
                    <InfoRow label={t('detail.margin')}>
                      <span className={marginClass(order.marginPercent)}>
                        {f.money(order.marginTotal)} ({order.marginPercent == null ? '—' : f.percent(order.marginPercent, true)})
                      </span>
                    </InfoRow>
                  </>
                )}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('detail.info')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('form.customer')}>
                  <Link href={`/sales/customers/${order.customer.id}`} className="hover:underline">
                    {order.customer.name}
                  </Link>
                </InfoRow>
                <InfoRow label={t('detail.customerBalance')}>{f.money(order.customer.balance)}</InfoRow>
                <InfoRow label={t('detail.creditLimit')}>
                  {order.customer.creditLimit == null ? t('customers.fields.noLimit') : f.money(order.customer.creditLimit)}
                </InfoRow>
                <InfoRow label={t('form.warehouse')}>
                  <span dir="ltr">{order.warehouse.code}</span>
                </InfoRow>
                {order.quotationNo && (
                  <InfoRow label={t('detail.quotationNo')}>
                    <span dir="ltr">{order.quotationNo}</span>
                  </InfoRow>
                )}
                {order.validUntil && <InfoRow label={t('form.validUntil')}>{f.date(order.validUntil)}</InfoRow>}
                {order.confirmedAt && <InfoRow label={t('detail.confirmedAt')}>{f.dateTime(order.confirmedAt)}</InfoRow>}
                <InfoRow label={t('detail.createdBy')}>{order.createdBy.fullName}</InfoRow>
              </dl>
              {order.notes && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{order.notes}</p>}
            </CardBody>
          </Card>

          {!isQuotation && (
            <Card>
              <CardHeader title={t('detail.deliveries')} />
              <CardBody>
                {order.deliveries.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('detail.noDeliveries')}</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {order.deliveries.map((d) => (
                      <li key={d.id} className="flex justify-between gap-3">
                        <Link href={`/sales/deliveries/${d.id}`} dir="ltr" className="hover:text-mod-sales-strong hover:underline">
                          {d.number}
                        </Link>
                        <span className="text-slate-500">{f.date(d.deliveredAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'confirm'}
        onClose={() => setDialog(null)}
        onConfirm={() => confirm(false)}
        loading={busy}
        title={t('detail.confirmTitle', { number: order.number })}
        message={t('detail.confirmBody')}
        confirmLabel={t('detail.confirm')}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        onConfirm={cancel}
        loading={busy}
        danger
        title={t('detail.cancelTitle', { number: order.number })}
        message={t('detail.cancelBody')}
        confirmLabel={isQuotation ? t('detail.cancelQuotation') : t('detail.cancelOrder')}
      />

      <Modal
        open={stock != null}
        onClose={() => setConfirmError(null)}
        size="lg"
        title={t('stockError.title')}
        footer={
          <Button variant="secondary" onClick={() => setConfirmError(null)}>
            {tc('actions.close')}
          </Button>
        }
      >
        <p className="mb-3 text-sm text-slate-700">{t('stockError.body')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="h-9 px-3 text-start">{t('form.product')}</th>
                <th className="h-9 px-3 text-end">{t('stockError.required')}</th>
                <th className="h-9 px-3 text-end">{t('stockError.available')}</th>
              </tr>
            </thead>
            <tbody>
              {stock?.shortages.map((s) => (
                <tr key={s.productId} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    {s.name} <span dir="ltr" className="text-xs text-slate-500">({s.sku})</span>
                  </td>
                  <td className="px-3 py-2 text-end tabular-nums">
                    {f.qty(s.required)} <span dir="ltr">{s.unitCode}</span>
                  </td>
                  <td className="px-3 py-2 text-end font-medium text-red-700 tabular-nums">
                    {f.qty(s.available)} <span dir="ltr">{s.unitCode}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      <Modal
        open={credit != null}
        onClose={() => setConfirmError(null)}
        loading={busy}
        size="sm"
        title={t('creditError.title')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmError(null)} disabled={busy}>
              {tc('actions.close')}
            </Button>
            {credit?.canOverride && (
              <Button variant="danger" disabled={!override} loading={busy} onClick={() => confirm(true)}>
                {t('detail.confirm')}
              </Button>
            )}
          </>
        }
      >
        {credit && (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">{t('creditError.body')}</p>
            <dl className="divide-y divide-slate-100">
              <InfoRow label={t('creditError.limit')}>{f.money(credit.credit.creditLimit)}</InfoRow>
              <InfoRow label={t('creditError.balance')}>{f.money(credit.credit.balance)}</InfoRow>
              <InfoRow label={t('creditError.orderTotal')}>{f.money(credit.credit.orderTotal)}</InfoRow>
              <InfoRow label={t('creditError.projected')}>{f.money(credit.credit.projected)}</InfoRow>
              <InfoRow label={t('creditError.excess')} strong>
                <span className="text-red-700">{f.money(credit.credit.excess)}</span>
              </InfoRow>
            </dl>
            {credit.canOverride ? (
              <Checkbox label={t('creditError.override')} checked={override} onChange={(e) => setOverride(e.target.checked)} />
            ) : (
              <Alert tone="warning">{t('creditError.noOverride')}</Alert>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
