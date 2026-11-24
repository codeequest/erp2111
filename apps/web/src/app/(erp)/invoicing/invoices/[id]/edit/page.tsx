'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { InvoiceDetail } from '@erp/shared';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { InvoiceForm } from '@/components/invoicing/invoice-form';
import { useInvoiceError } from '@/components/invoicing/shared';

export default function EditInvoicePage() {
  const t = useT('invoicing');
  const tc = useT('common');
  const errorText = useInvoiceError();
  const { id } = useParams<{ id: string }>();
  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<InvoiceDetail>(`/invoicing/invoices/${id}`)
      .then((i) => (i.can.edit && i.type === 'CUSTOMER_INVOICE' ? setInv(i) : setError(t('invoices.errors.NOT_DRAFT'))))
      .catch((e) => setError(errorText(e)));
  }, [id, errorText, t]);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[
          { label: t('invoices.title'), href: '/invoicing/invoices' },
          { label: inv?.number ?? '…', href: `/invoicing/invoices/${id}`, ltr: true },
          { label: tc('actions.edit') },
        ]}
        title={inv ? t('invoices.form.editTitle', { number: inv.number }) : tc('actions.edit')}
      />
      {error ? <Alert tone="error">{error}</Alert> : inv ? <InvoiceForm initial={inv} /> : <Spinner label={tc('labels.loading')} />}
    </div>
  );
}
