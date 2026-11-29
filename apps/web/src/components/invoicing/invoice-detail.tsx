'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Ban, Banknote, CheckCircle2, FileDown, Pencil, Undo2 } from 'lucide-react';
import type { InvoiceCreditNoteInput, InvoiceDetail } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Input,
  Modal,
  PageHeader,
  Spinner,
  useToast,
} from '@/components/ui';
import { useFormat, useLocale, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InfoRow, InvoiceStatusBadge, errorDetail, isDecimal, normaliseDecimal, useInvoiceError } from './shared';

export function InvoiceDetailView({ id }: { id: string }) {
  const t = useT('invoicing');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const { can } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const errorText = useInvoiceError();

  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'post' | 'cancel' | 'credit' | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [creditQty, setCreditQty] = useState<Record<string, string>>({});
  const [creditError, setCreditError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<InvoiceDetail>(`/invoicing/invoices/${id}`)
      .then(setInv)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  async function act(path: 'post' | 'cancel') {
    setBusy(true);
    try {
      const r = await api<InvoiceDetail>(`/invoicing/invoices/${id}/${path}`, { method: 'POST' });
      setInv(r);
      setDialog(null);
      toast.success(path === 'post' ? t('invoices.detail.posted', { number: r.number }) : t('invoices.detail.cancelled'));
    } catch (e) {
      setDialog(null);
      toast.error(errorText(e), errorDetail(e));
    } finally {
      setBusy(false);
    }
  }

  function openCredit() {
    if (!inv) return;
    setCreditQty(Object.fromEntries(inv.lines.map((l) => [l.id, l.quantity])));
    setCreditError(null);
    setDialog('credit');
  }

  // Estimated credit incl. tax: proportional to each line total (same discount and tax as the invoice).
  const creditEstimate = useMemo(() => {
    if (!inv) return 0;
    return inv.lines.reduce((sum, l) => {
      const q = Number(normaliseDecimal(creditQty[l.id] ?? '0')) || 0;
      const full = Number(l.quantity);
      return sum + (full > 0 ? (Number(l.lineTotal) * q) / full : 0);
    }, 0);
  }, [inv, creditQty]);

  async function createCredit() {
    if (!inv) return;
    const lines = inv.lines
      .map((l) => ({ invoiceLineId: l.id, quantity: normaliseDecimal(creditQty[l.id] ?? '') }))
      .filter((l) => l.quantity !== '' && Number(l.quantity) > 0);
    const bad = inv.lines.some((l) => {
      const q = normaliseDecimal(creditQty[l.id] ?? '');
      return q !== '' && (!isDecimal(q) || Number(q) > Number(l.quantity));
    });
    if (bad) return setCreditError(t('invoices.form.invalidLines'));
    if (!lines.length) return setCreditError(t('invoices.creditNote.none'));
    if (creditEstimate - Number(inv.creditableRemaining) > 0.05) return setCreditError(t('invoices.creditNote.exceeds'));
    setBusy(true);
    try {
      const body: InvoiceCreditNoteInput = { lines };
      const cn = await api<InvoiceDetail>(`/invoicing/invoices/${inv.id}/credit-note`, { method: 'POST', body: JSON.stringify(body) });
      toast.success(t('invoices.creditNote.created'));
      setDialog(null);
      router.push(`/invoicing/invoices/${cn.id}`);
    } catch (e) {
      setCreditError([errorText(e), errorDetail(e)].filter(Boolean).join(' — '));
    } finally {
      setBusy(false);
    }
  }

  async function downloadPdf() {
    if (!inv) return;
    setDownloading(true);
    try {
      await apiDownload(`/invoicing/invoices/${id}/pdf?lang=${locale}`, `${inv.number}.pdf`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setDownloading(false);
    }
  }

  const listLabel = t('invoices.title');
  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="invoicing" breadcrumbs={[{ label: listLabel, href: '/invoicing/invoices' }]} title={listLabel} />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!inv) return <Spinner label={tc('labels.loading')} />;

  const isCredit = inv.type === 'CUSTOMER_CREDIT_NOTE';
  const posted = inv.status !== 'DRAFT' && inv.status !== 'CANCELLED';
  const payable = !isCredit && (inv.status === 'POSTED' || inv.status === 'PARTIALLY_PAID') && Number(inv.amountDue) > 0;
  const docDiscount = Math.round((Number(inv.subtotal) - Number(inv.netTotal)) * 100) / 100;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: listLabel, href: '/invoicing/invoices' }, { label: inv.number, ltr: true }]}
        title={inv.number}
        titleLtr
        status={<InvoiceStatusBadge status={inv.status} overdue={inv.overdue} />}
        subtitle={
          <>
            <span className="font-medium text-slate-700">{t(`type.${inv.type}`)}</span>
            {' · '}
            <bdi>{inv.customer.name}</bdi>
            {' · '}
            <bdi>{f.date(inv.issueDate)}</bdi>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon={FileDown} onClick={downloadPdf} loading={downloading}>
              {t('invoices.detail.pdf')}
            </Button>
            {inv.can.cancel && (
              <Button variant="secondary" icon={Ban} onClick={() => setDialog('cancel')}>
                {t('invoices.detail.cancel')}
              </Button>
            )}
            {inv.can.edit && !isCredit && (
              <Button variant="secondary" icon={Pencil} href={`/invoicing/invoices/${inv.id}/edit`}>
                {tc('actions.edit')}
              </Button>
            )}
            {inv.can.creditNote && (
              <Button variant="secondary" icon={Undo2} iconClassName="rtl:rotate-180" onClick={openCredit}>
                {t('invoices.detail.creditNote')}
              </Button>
            )}
            {payable && can('invoicing.payment.record') && (
              <Button
                icon={Banknote}
                href={`/invoicing/payments/new?direction=IN&partner=${encodeURIComponent(inv.customer.code)}&doc=${inv.id}`}
              >
                {t('invoices.detail.recordPayment')}
              </Button>
            )}
            {inv.can.post && (
              <Button icon={CheckCircle2} onClick={() => setDialog('post')}>
                {t('invoices.detail.post')}
              </Button>
            )}
          </>
        }
      />

      {inv.status === 'DRAFT' && <Alert tone="info">{t('invoices.detail.draftInfo')}</Alert>}
      {posted && <Alert tone="info">{t('invoices.detail.postedInfo')}</Alert>}
      {inv.status === 'CANCELLED' && <Alert tone="warning">{t('invoices.detail.cancelledInfo')}</Alert>}
      {isCredit && inv.originalInvoice && (
        <Alert tone="info">
          <Link href={`/invoicing/invoices/${inv.originalInvoice.id}`} className="font-medium underline">
            {t('invoices.detail.creditNoteOf', { number: inv.originalInvoice.number })}
          </Link>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('invoices.detail.lines')} />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600 uppercase tracking-wide rtl:normal-case rtl:tracking-normal">
                <tr>
                  <th className="h-10 px-4 text-start">{t('invoices.form.product')}</th>
                  <th className="h-10 px-3 text-end">{t('invoices.form.quantity')}</th>
                  <th className="hidden h-10 px-3 text-end sm:table-cell">{t('invoices.form.unitPrice')}</th>
                  <th className="hidden h-10 px-3 text-end md:table-cell">{t('invoices.form.discountPct')}</th>
                  <th className="hidden h-10 px-3 text-end md:table-cell">{t('invoices.form.tax')}</th>
                  <th className="h-10 px-4 text-end">{t('invoices.form.lineTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{l.description}</div>
                      {l.product && (
                        <div dir="ltr" className="text-start text-xs text-slate-500">
                          {l.product.sku}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-end whitespace-nowrap tabular-nums">
                      {f.qty(l.quantity)} {l.unitCode && <span dir="ltr" className="text-xs text-slate-500">{l.unitCode}</span>}
                    </td>
                    <td className="hidden px-3 py-3 text-end tabular-nums sm:table-cell">{f.money(l.unitPrice)}</td>
                    <td className="hidden px-3 py-3 text-end tabular-nums md:table-cell">{Number(l.discountPct) ? f.number(l.discountPct) : '—'}</td>
                    <td className="hidden px-3 py-3 text-end tabular-nums md:table-cell">{f.number(l.taxRate)}</td>
                    <td className="px-4 py-3 text-end font-medium text-slate-900 tabular-nums">{f.money(l.lineSubtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t('invoices.detail.totals')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={tc('labels.subtotal')}>{f.money(inv.subtotal)}</InfoRow>
                {docDiscount > 0 && <InfoRow label={t('invoices.detail.discount')}><span dir="ltr">−{f.money(docDiscount)}</span></InfoRow>}
                <InfoRow label={t('invoices.detail.net')}>{f.money(inv.netTotal)}</InfoRow>
                <InfoRow label={t('invoices.detail.tax')}>{f.money(inv.taxTotal)}</InfoRow>
                <InfoRow label={t('invoices.detail.total')} strong>
                  {f.money(inv.total)} <span className="text-xs font-normal text-slate-500">{inv.currency}</span>
                </InfoRow>
                {!isCredit && posted && (
                  <>
                    <InfoRow label={t('invoices.detail.paid')}>{f.money(inv.amountPaid)}</InfoRow>
                    <InfoRow label={t('invoices.detail.due')} strong>
                      <span className={inv.overdue ? 'text-red-700' : undefined}>{f.money(inv.amountDue)}</span>
                    </InfoRow>
                  </>
                )}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('invoices.detail.info')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('invoices.detail.customer')}>
                  <bdi>{inv.customer.name}</bdi>{' '}
                  <span dir="ltr" className="text-xs text-slate-500">
                    {inv.customer.code}
                  </span>
                </InfoRow>
                {inv.salesOrder && (
                  <InfoRow label={t('invoices.detail.order')}>
                    <Link href={`/sales/orders/${inv.salesOrder.id}`} dir="ltr" className="hover:underline">
                      {inv.salesOrder.number}
                    </Link>
                  </InfoRow>
                )}
                {inv.originalInvoice && (
                  <InfoRow label={t('invoices.detail.originalInvoice')}>
                    <Link href={`/invoicing/invoices/${inv.originalInvoice.id}`} dir="ltr" className="hover:underline">
                      {inv.originalInvoice.number}
                    </Link>
                  </InfoRow>
                )}
                {inv.customerReturn && (
                  <InfoRow label={t('invoices.detail.customerReturn')}>
                    <span dir="ltr">{inv.customerReturn.number}</span>
                  </InfoRow>
                )}
                <InfoRow label={t('invoices.detail.issueDate')}>{f.date(inv.issueDate)}</InfoRow>
                {!isCredit && <InfoRow label={t('invoices.detail.dueDate')}>{f.date(inv.dueDate)}</InfoRow>}
                {inv.postedAt && <InfoRow label={t('invoices.detail.postedAt')}>{f.dateTime(inv.postedAt)}</InfoRow>}
                <InfoRow label={t('invoices.detail.createdBy')}>{inv.createdBy.fullName}</InfoRow>
              </dl>
              {inv.notes && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{inv.notes}</p>}
            </CardBody>
          </Card>

          {!isCredit && (
            <Card>
              <CardHeader title={t('invoices.detail.creditNotes')} />
              <CardBody>
                {inv.creditNotes.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('invoices.detail.noCreditNotes')}</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {inv.creditNotes.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-3">
                        <Link href={`/invoicing/invoices/${c.id}`} dir="ltr" className="font-medium hover:underline">
                          {c.number}
                        </Link>
                        <span className="flex items-center gap-2">
                          <InvoiceStatusBadge status={c.status} />
                          <span className="tabular-nums">{f.money(c.total)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {posted && (
                  <dl className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                    <InfoRow label={t('invoices.detail.credited')}>{f.money(inv.creditedTotal)}</InfoRow>
                    <InfoRow label={t('invoices.detail.creditable')}>{f.money(inv.creditableRemaining)}</InfoRow>
                  </dl>
                )}
              </CardBody>
            </Card>
          )}

          {posted && (
            <Card>
              <CardHeader title={t('invoices.detail.payments')} />
              <CardBody>
                {inv.payments.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('invoices.detail.noPayments')}</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {inv.payments.map((p) => (
                      <li key={p.paymentId} className="flex justify-between gap-3">
                        <span dir="ltr">{p.number}</span>
                        <span className="text-slate-500">{f.date(p.paidAt)}</span>
                        <span className="tabular-nums">{f.money(p.amount)}</span>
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
        open={dialog === 'post'}
        onClose={() => setDialog(null)}
        onConfirm={() => act('post')}
        loading={busy}
        title={t('invoices.detail.postTitle', { number: inv.number })}
        message={t('invoices.detail.postBody')}
        confirmLabel={t('invoices.detail.post')}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        onConfirm={() => act('cancel')}
        loading={busy}
        danger
        title={t('invoices.detail.cancelTitle', { number: inv.number })}
        message={t('invoices.detail.cancelBody')}
        confirmLabel={t('invoices.detail.cancel')}
      />

      <Modal
        open={dialog === 'credit'}
        onClose={() => setDialog(null)}
        loading={busy}
        size="2xl"
        title={t('invoices.creditNote.title', { number: inv.number })}
        description={t('invoices.creditNote.body')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)} disabled={busy}>
              {tc('actions.cancel')}
            </Button>
            <Button loading={busy} onClick={createCredit}>
              {t('invoices.creditNote.create')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {creditError && <Alert tone="error">{creditError}</Alert>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="h-9 px-3 text-start">{t('invoices.creditNote.line')}</th>
                  <th className="h-9 px-3 text-end">{t('invoices.creditNote.invoicedQty')}</th>
                  <th className="h-9 w-32 px-3 text-end">{t('invoices.creditNote.creditQty')}</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <tr key={l.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{l.description}</td>
                    <td className="px-3 py-2 text-end tabular-nums">{f.qty(l.quantity)}</td>
                    <td className="px-3 py-2">
                      <Input
                        numeric
                        aria-label={`${t('invoices.creditNote.creditQty')} ${i + 1}`}
                        value={creditQty[l.id] ?? ''}
                        onChange={(e) => setCreditQty((q) => ({ ...q, [l.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-slate-600">{t('invoices.creditNote.remaining', { amount: f.money(inv.creditableRemaining) })}</p>
          <p className="text-sm font-medium text-slate-900">
            {t('invoices.creditNote.estimate', { amount: f.money(Math.round(creditEstimate * 100) / 100) })}
          </p>
        </div>
      </Modal>
    </div>
  );
}
