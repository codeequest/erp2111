'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileSpreadsheet, FileStack, FileText } from 'lucide-react';
import type { PaymentPartnerOption, PaymentPartnerType, PaymentStatement } from '@erp/shared';
import { Alert, Button, Card, CardBody, EmptyState, Field, Input, PageHeader, Select, Spinner, useToast } from '@/components/ui';
import { useFormat, useLocale, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { documentHref, PartnerPicker, todayIso, usePaymentError } from './shared';

export function StatementView() {
  const t = useT('payments');
  const tc = useT('common');
  const f = useFormat();
  const { locale } = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const errorText = usePaymentError();

  const partnerType: PaymentPartnerType = params.get('partnerType') === 'supplier' ? 'supplier' : 'customer';
  const partnerId = params.get('partnerId') ?? '';
  const today = todayIso();
  const dateTo = params.get('dateTo') ?? today;
  const dateFrom = params.get('dateFrom') ?? `${dateTo.slice(0, 4)}-01-01`;

  const [statement, setStatement] = useState<PaymentStatement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pdf' | 'xlsx' | null>(null);

  function update(next: Record<string, string | null>) {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.replace(`/invoicing/statements?${q}`);
  }

  const query = new URLSearchParams({ partnerType, partnerId, dateFrom, dateTo }).toString();

  useEffect(() => {
    setError(null);
    if (!partnerId) {
      setStatement(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api<PaymentStatement>(`/invoicing/payments/statement?${query}`)
      .then((s) => !cancelled && setStatement(s))
      .catch((e) => {
        if (cancelled) return;
        setStatement(null);
        setError(errorText(e));
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [partnerId, query, errorText]);

  async function download(kind: 'pdf' | 'xlsx') {
    setBusy(kind);
    try {
      const path = kind === 'pdf' ? 'statement/pdf' : 'statement/export';
      await apiDownload(`/invoicing/payments/${path}?${query}&lang=${locale}`, `statement.${kind}`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const initial: PaymentPartnerOption | null =
    statement && statement.partner.id === partnerId
      ? { id: statement.partner.id, code: statement.partner.code, name: statement.partner.name, openBalance: '0', openDocuments: 0 }
      : null;
  const s = statement && statement.partner.id === partnerId ? statement : null;
  const money = (v: string) => (s ? f.currency(v, s.currency) : f.money(v));
  const kindLabel = (k: string) => (k === 'INVOICE' && partnerType === 'supplier' ? t('kind.BILL') : t(`kind.${k as 'INVOICE'}`));
  const refLabel = (r: string | null) => {
    if (!r) return '—';
    const [head, ...rest] = r.split(' ');
    const methods = ['CASH', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
    return methods.includes(head) ? [t(`method.${head as 'CASH'}`), ...rest].join(' ') : r;
  };

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('statement.title') }]}
        title={t('statement.title')}
        subtitle={t('statement.subtitle')}
        actions={
          s ? (
            <>
              <Button variant="secondary" icon={FileSpreadsheet} loading={busy === 'xlsx'} onClick={() => download('xlsx')}>
                {t('statement.excel')}
              </Button>
              <Button variant="secondary" icon={FileText} loading={busy === 'pdf'} onClick={() => download('pdf')}>
                {t('statement.pdf')}
              </Button>
            </>
          ) : undefined
        }
      />

      <Card>
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('statement.partnerType')}>
              <Select value={partnerType} onChange={(e) => update({ partnerType: e.target.value, partnerId: null })}>
                <option value="customer">{t('partnerType.customer')}</option>
                <option value="supplier">{t('partnerType.supplier')}</option>
              </Select>
            </Field>
            <Field label={t('statement.dateFrom')}>
              <Input type="date" value={dateFrom} max={dateTo} onChange={(e) => update({ dateFrom: e.target.value })} />
            </Field>
            <Field label={t('statement.dateTo')}>
              <Input type="date" value={dateTo} min={dateFrom} onChange={(e) => update({ dateTo: e.target.value })} />
            </Field>
          </div>
          <PartnerPicker
            key={partnerType}
            partnerType={partnerType}
            value={partnerId}
            initial={initial}
            onChange={(p) => update({ partnerId: p?.id ?? null })}
          />
        </CardBody>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      {!partnerId ? (
        <Card>
          <EmptyState icon={FileStack} module="invoicing" title={t('statement.title')} description={t('statement.choose')} />
        </Card>
      ) : loading && !s ? (
        <Card>
          <CardBody>
            <Spinner label={tc('labels.loading')} />
          </CardBody>
        </Card>
      ) : s ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {(
              [
                ['opening', s.openingBalance],
                ['invoiced', s.totalInvoiced],
                ['credited', s.totalCredited],
                ['paid', s.totalPaid],
                ['closing', s.closingBalance],
              ] as const
            ).map(([k, v]) => (
              <Card key={k} className={k === 'closing' ? 'p-4 ring-1 ring-mod-invoicing/40' : 'p-4'}>
                <div className="text-sm font-medium text-slate-500">{t(`statement.${k}`)}</div>
                <div className={k === 'closing' ? 'mt-1 text-xl font-semibold text-slate-900 tabular-nums' : 'mt-1 text-lg font-semibold text-slate-900 tabular-nums'}>
                  {money(v)}
                </div>
              </Card>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            {partnerType === 'customer' ? t('statement.balanceHintCustomer') : t('statement.balanceHintSupplier')}
          </p>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 rtl:normal-case rtl:tracking-normal">
                  <tr>
                    <th className="h-10 px-4 text-start">{t('statement.date')}</th>
                    <th className="h-10 px-4 text-start">{t('statement.type')}</th>
                    <th className="h-10 px-4 text-start">{t('statement.number')}</th>
                    <th className="hidden h-10 px-4 text-start md:table-cell">{t('statement.reference')}</th>
                    <th className="h-10 px-4 text-end">{t('statement.debit')}</th>
                    <th className="h-10 px-4 text-end">{t('statement.credit')}</th>
                    <th className="h-10 px-4 text-end">{t('statement.balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-slate-100 bg-slate-50/60 font-medium">
                    <td className="h-11 px-4">{f.date(s.dateFrom)}</td>
                    <td className="h-11 px-4" colSpan={3}>{t('statement.opening')}</td>
                    <td className="hidden md:table-cell" />
                    <td />
                    <td className="h-11 px-4 text-end tabular-nums">{f.money(s.openingBalance)}</td>
                  </tr>
                  {s.entries.length === 0 && (
                    <tr className="border-t border-slate-100">
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">{t('statement.empty')}</td>
                    </tr>
                  )}
                  {s.entries.map((e) => (
                    <tr key={`${e.kind}-${e.id}`} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="h-11 px-4">{f.date(e.date)}</td>
                      <td className="h-11 px-4">{kindLabel(e.kind)}</td>
                      <td className="h-11 px-4">
                        <Link
                          href={e.kind === 'PAYMENT' ? `/invoicing/payments/${e.id}` : documentHref(partnerType === 'supplier' ? 'SUPPLIER_BILL' : 'CUSTOMER_INVOICE', e.id)}
                          dir="ltr"
                          className="rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        >
                          {e.number}
                        </Link>
                      </td>
                      <td className="hidden h-11 px-4 text-slate-600 md:table-cell">{refLabel(e.reference)}</td>
                      <td className="h-11 px-4 text-end tabular-nums">{Number(e.debit) ? f.money(e.debit) : ''}</td>
                      <td className="h-11 px-4 text-end tabular-nums">{Number(e.credit) ? f.money(e.credit) : ''}</td>
                      <td className="h-11 px-4 text-end font-medium tabular-nums">{f.money(e.balance)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-200 bg-slate-50/60 font-semibold">
                    <td className="h-11 px-4">{f.date(s.dateTo)}</td>
                    <td className="h-11 px-4" colSpan={2}>{t('statement.closing')}</td>
                    <td className="hidden md:table-cell" />
                    <td className="h-11 px-4 text-end tabular-nums">{f.money(s.totalInvoiced)}</td>
                    <td className="h-11 px-4 text-end tabular-nums">{f.money(String(Number(s.totalCredited) + Number(s.totalPaid)))}</td>
                    <td className="h-11 px-4 text-end tabular-nums">{f.money(s.closingBalance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
