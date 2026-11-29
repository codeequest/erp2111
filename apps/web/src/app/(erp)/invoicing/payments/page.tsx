'use client';

import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Download } from 'lucide-react';
import { Button, PageHeader, useToast } from '@/components/ui';
import { useLocale, useT } from '@/i18n';
import { apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { filtersToParams, PaymentsList, type PaymentFilters } from '@/components/payments/payments-list';
import { usePaymentError } from '@/components/payments/shared';

export default function PaymentsPage() {
  const t = useT('payments');
  const tc = useT('common');
  const { locale } = useLocale();
  const { can } = useAuth();
  const toast = useToast();
  const errorText = usePaymentError();
  const [total, setTotal] = useState<number | null>(null);
  const [filters, setFilters] = useState<PaymentFilters | null>(null);
  const [exporting, setExporting] = useState(false);

  async function exportXlsx() {
    if (!filters) return;
    const params = filtersToParams(filters);
    params.set('lang', locale);
    setExporting(true);
    try {
      await apiDownload(`/invoicing/payments/export?${params}`, 'payments.xlsx');
      toast.success(t('list.exportDone'));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('list.title') }]}
        title={t('list.title')}
        subtitle={total == null ? t('list.subtitle') : t('list.count', { count: total })}
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={exportXlsx}>
              {tc('actions.export')}
            </Button>
            {can('invoicing.payment.record') && (
              <>
                <Button variant="secondary" icon={ArrowUpRight} iconClassName="rtl:-scale-x-100" href="/invoicing/payments/new?direction=OUT">
                  {t('list.newOut')}
                </Button>
                <Button icon={ArrowDownLeft} iconClassName="rtl:-scale-x-100" href="/invoicing/payments/new?direction=IN">
                  {t('list.newIn')}
                </Button>
              </>
            )}
          </>
        }
      />
      <PaymentsList onTotal={setTotal} onFilters={setFilters} />
    </div>
  );
}
