'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { SalesOrderDetail } from '@erp/shared';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { QuotationForm } from '@/components/sales/quotation-form';
import { useSalesError } from '@/components/sales/shared';

export default function EditQuotationPage() {
  const t = useT('sales');
  const tc = useT('common');
  const errorText = useSalesError();
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<SalesOrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<SalesOrderDetail>(`/sales/orders/${id}`)
      .then((o) => (o.can.edit ? setOrder(o) : setError(t('errors.notEditable'))))
      .catch((e) => setError(errorText(e)));
  }, [id, errorText, t]);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[
          { label: t('quotations.title'), href: '/sales/quotations' },
          { label: order?.number ?? '…', href: `/sales/quotations/${id}`, ltr: true },
          { label: tc('actions.edit') },
        ]}
        title={t('quotations.edit')}
        subtitle={order && <span dir="ltr">{order.number}</span>}
      />
      {error ? <Alert tone="error">{error}</Alert> : order ? <QuotationForm initial={order} /> : <Spinner label={tc('labels.loading')} />}
    </div>
  );
}
