'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui';
import { useT } from '@/i18n';
import { InvoiceForm } from '@/components/invoicing/invoice-form';

export default function NewInvoicePage() {
  const t = useT('invoicing');
  // ?salesOrderId=… preselects the order (button "Invoice" on a sales order).
  const [salesOrderId, setSalesOrderId] = useState<string | null>(null);
  useEffect(() => {
    setSalesOrderId(new URLSearchParams(window.location.search).get('salesOrderId') ?? '');
  }, []);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('invoices.title'), href: '/invoicing/invoices' }, { label: t('invoices.form.newTitle') }]}
        title={t('invoices.form.newTitle')}
      />
      {salesOrderId != null && <InvoiceForm salesOrderId={salesOrderId || undefined} />}
    </div>
  );
}
