'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FileStack } from 'lucide-react';
import type { PaymentDetail } from '@erp/shared';
import { Alert, Button, Card, CardBody, CardHeader, PageHeader, Spinner } from '@/components/ui';
import { InfoRow } from '@/components/sales/shared';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { DocStatusBadge, documentHref, usePaymentError } from './shared';

export function PaymentDetailView({ id }: { id: string }) {
  const t = useT('payments');
  const tc = useT('common');
  const f = useFormat();
  const errorText = usePaymentError();
  const [p, setP] = useState<PaymentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<PaymentDetail>(`/invoicing/payments/${id}`)
      .then((res) => !cancelled && setP(res))
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [id, errorText]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!p) return <Spinner label={tc('labels.loading')} className="py-16" />;

  const money = (v: string) => f.currency(v, p.currency);
  const partnerType = p.direction === 'IN' ? 'customer' : 'supplier';
  const statementHref = `/invoicing/statements?partnerType=${partnerType}&partnerId=${p.partner.id}`;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('list.title'), href: '/invoicing/payments' }, { label: p.number, ltr: true }]}
        title={p.number}
        titleLtr
        subtitle={`${t(`directionLong.${p.direction}`)} · ${p.partner.name}`}
        actions={
          <Button variant="secondary" icon={FileStack} href={statementHref}>
            {t('detail.statement')}
          </Button>
        }
      />

      <Alert tone="info">{t('detail.immutable')}</Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('detail.allocations')} />
          {p.allocations.length === 0 ? (
            <CardBody>
              <p className="text-sm text-slate-500">{t('detail.noAllocations')}</p>
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 rtl:normal-case rtl:tracking-normal">
                  <tr>
                    <th className="h-10 px-4 text-start">{t('detail.document')}</th>
                    <th className="hidden h-10 px-4 text-start sm:table-cell">{t('form.dueDate')}</th>
                    <th className="hidden h-10 px-4 text-end md:table-cell">{t('form.total')}</th>
                    <th className="h-10 px-4 text-start">{t('detail.status')}</th>
                    <th className="h-10 px-4 text-end">{t('detail.paid')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.allocations.map((a) => (
                    <tr key={a.documentId} className="border-t border-slate-100">
                      <td className="h-12 px-4">
                        <Link
                          href={documentHref(a.type, a.documentId)}
                          dir="ltr"
                          className="rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                        >
                          {a.number}
                        </Link>
                      </td>
                      <td className="hidden h-12 px-4 sm:table-cell">{f.date(a.dueDate ?? a.issueDate)}</td>
                      <td className="hidden h-12 px-4 text-end tabular-nums md:table-cell">{f.money(a.total)}</td>
                      <td className="h-12 px-4">
                        <DocStatusBadge status={a.status} />
                      </td>
                      <td className="h-12 px-4 text-end font-medium tabular-nums">{f.money(a.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t('detail.amount')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('detail.amount')} strong>{money(p.amount)}</InfoRow>
                <InfoRow label={t('detail.allocated')}>{money(p.allocated)}</InfoRow>
                <InfoRow label={t('detail.unallocated')}>
                  <span className={Number(p.unallocated) > 0 ? 'text-amber-800' : undefined}>{money(p.unallocated)}</span>
                </InfoRow>
              </dl>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('form.payment')} />
            <CardBody>
              <dl className="divide-y divide-slate-100">
                <InfoRow label={t('detail.partner')}>
                  {p.partner.name} <span dir="ltr" className="text-slate-500">({p.partner.code})</span>
                </InfoRow>
                <InfoRow label={t('detail.date')}>{f.date(p.paidAt)}</InfoRow>
                <InfoRow label={t('detail.method')}>{t(`method.${p.method}`)}</InfoRow>
                <InfoRow label={t('detail.reference')}>{p.reference ? <span dir="ltr">{p.reference}</span> : '—'}</InfoRow>
                <InfoRow label={t('detail.createdBy')}>{p.createdBy.fullName}</InfoRow>
              </dl>
              {p.notes && (
                <div className="mt-3 border-t border-slate-100 pt-3 text-sm">
                  <div className="text-slate-500">{t('detail.notes')}</div>
                  <p className="mt-1 whitespace-pre-line text-slate-900">{p.notes}</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
