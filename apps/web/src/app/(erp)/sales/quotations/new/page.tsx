'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui';
import { useT } from '@/i18n';
import { QuotationForm } from '@/components/sales/quotation-form';

export default function NewQuotationPage() {
  const t = useT('sales');
  // ?customerId=… preselects the customer (link from the customer page).
  const [customerId, setCustomerId] = useState<string | null>(null);
  useEffect(() => {
    setCustomerId(new URLSearchParams(window.location.search).get('customerId') ?? '');
  }, []);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('quotations.title'), href: '/sales/quotations' }, { label: t('quotations.new') }]}
        title={t('quotations.new')}
      />
      {customerId != null && <QuotationForm defaultCustomerId={customerId || undefined} />}
    </div>
  );
}
