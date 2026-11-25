'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarClock, FileSpreadsheet } from 'lucide-react';
import {
  PAYMENT_AGING_BUCKETS,
  type PaymentAgingAmounts,
  type PaymentAgingReport,
  type PaymentPartnerType,
} from '@erp/shared';
import { Alert, Button, Card, CardBody, EmptyState, Field, Input, PageHeader, Skeleton, Tabs, useToast } from '@/components/ui';
import { useFormat, useLocale, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { todayIso, usePaymentError } from './shared';

const BUCKET_TONE: Record<string, string> = {
  d0_30: 'text-slate-900',
  d31_60: 'text-amber-800',
  d61_90: 'text-orange-800',
  d90_plus: 'text-red-700',
};

export function AgingView() {
  const t = useT('payments');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = usePaymentError();

  const partnerType: PaymentPartnerType = params.get('partnerType') === 'supplier' ? 'supplier' : 'customer';
  const asOf = params.get('asOf') || todayIso();

  const [report, setReport] = useState<PaymentAgingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reload, setReload] = useState(0);

  function update(next: Record<string, string | null>) {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.replace(`/invoicing/aging?${q}`);
  }

  const query = new URLSearchParams({ partnerType, asOf }).toString();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api<PaymentAgingReport>(`/invoicing/payments/aging?${query}`)
      .then((r) => !cancelled && setReport(r))
      .catch((e) => {
        if (cancelled) return;
        setReport(null);
        setError(errorText(e));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [query, errorText, reload]);

  async function exportXlsx() {
    setExporting(true);
    try {
      await apiDownload(`/invoicing/payments/aging/export?${query}&lang=${locale}`, `aging-${partnerType}-${asOf}.xlsx`);
      toast.success(t('list.exportDone'));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  const r = report && report.partnerType === partnerType ? report : null;
  const money = (v: string) => (r ? f.currency(v, r.currency) : f.money(v));
  const cell = (v: string) => (Number(v) ? f.money(v) : '—');
  const amounts = (a: PaymentAgingAmounts) => (
    <>
      {PAYMENT_AGING_BUCKETS.map((b) => (
        <td key={b} className={`h-11 px-4 text-end tabular-nums ${Number(a[b]) ? BUCKET_TONE[b] : 'text-slate-400'}`}>
          {cell(a[b])}
        </td>
      ))}
      <td className={`h-11 px-4 text-end tabular-nums ${Number(a.unapplied) ? 'text-slate-700' : 'text-slate-400'}`}>
        {cell(a.unapplied)}
      </td>
      <td className="h-11 px-4 text-end font-semibold tabular-nums text-slate-900">{f.money(a.total)}</td>
    </>
  );

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('aging.title') }]}
        title={t('aging.title')}
        subtitle={t('aging.subtitle')}
        actions={
          <Button variant="secondary" icon={FileSpreadsheet} loading={exporting} disabled={!r} onClick={exportXlsx}>
            {t('statement.excel')}
          </Button>
        }
      />

      <Card>
        <CardBody className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Tabs
            label={t('statement.partnerType')}
            items={[
              { key: 'customer', label: t('partnerTypes.customer') },
              { key: 'supplier', label: t('partnerTypes.supplier') },
            ]}
            value={partnerType}
            onChange={(k) => update({ partnerType: k })}
          />
          <div className="sm:w-48">
            <Field label={t('aging.asOf')}>
              <Input type="date" value={asOf} onChange={(e) => update({ asOf: e.target.value || null })} />
            </Field>
          </div>
        </CardBody>
      </Card>

      {error && (
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="secondary" onClick={() => setReload((n) => n + 1)}>
              {tc('actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      {loading && !r ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : r ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5" aria-busy={loading}>
            {PAYMENT_AGING_BUCKETS.map((b) => (
              <Card key={b} className="p-4">
                <div className="text-sm font-medium text-slate-500">{t(`aging.${b}`)}</div>
                <div className={`mt-1 text-lg font-semibold tabular-nums ${Number(r.totals[b]) ? BUCKET_TONE[b] : 'text-slate-900'}`}>
                  {money(r.totals[b])}
                </div>
              </Card>
            ))}
            <Card className="col-span-2 p-4 ring-1 ring-mod-invoicing/40 xl:col-span-1">
              <div className="text-sm font-medium text-slate-500">{t('aging.grandTotal')}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{money(r.totals.total)}</div>
            </Card>
          </div>

          {r.rows.length === 0 ? (
            <Card>
              <EmptyState icon={CalendarClock} module="invoicing" title={t('aging.title')} description={t('aging.empty')} />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    {t('aging.title')} · {t(`partnerTypes.${partnerType}`)} · {f.date(r.asOf)}
                  </caption>
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 rtl:normal-case rtl:tracking-normal">
                    <tr>
                      <th scope="col" className="h-10 px-4 text-start">{t('aging.partner')}</th>
                      <th scope="col" className="h-10 px-4 text-end">{t('aging.openDocuments')}</th>
                      {PAYMENT_AGING_BUCKETS.map((b) => (
                        <th key={b} scope="col" className="h-10 whitespace-nowrap px-4 text-end">
                          {t(`aging.${b}`)}
                        </th>
                      ))}
                      <th scope="col" className="h-10 px-4 text-end" title={t('aging.unappliedHint')}>
                        {t('aging.unapplied')}
                      </th>
                      <th scope="col" className="h-10 px-4 text-end">{t('aging.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => (
                      <tr key={row.partner.id} className="border-t border-slate-100 hover:bg-slate-50">
                        <th scope="row" className="h-11 px-4 text-start font-normal">
                          <Link
                            href={`/invoicing/statements?partnerType=${partnerType}&partnerId=${row.partner.id}&dateTo=${r.asOf}`}
                            className="rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            title={t('aging.statement')}
                          >
                            {row.partner.name}
                          </Link>
                          <div className="text-xs text-slate-500" dir="ltr">
                            {row.partner.code}
                          </div>
                        </th>
                        <td className="h-11 px-4 text-end tabular-nums">{row.openDocuments}</td>
                        {amounts(row)}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 bg-slate-50/60 font-semibold">
                      <th scope="row" className="h-11 px-4 text-start">{t('aging.grandTotal')}</th>
                      <td className="h-11 px-4 text-end tabular-nums">
                        {r.rows.reduce((n, row) => n + row.openDocuments, 0)}
                      </td>
                      {amounts(r.totals)}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
          <p className="text-xs text-slate-500">{t('aging.unappliedHint')}</p>
        </>
      ) : null}
    </div>
  );
}
