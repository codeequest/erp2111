'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, PageHeader } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { InvoicesList } from '@/components/invoicing/invoices-list';

export default function InvoicesPage() {
  const t = useT('invoicing');
  const { can } = useAuth();
  const [total, setTotal] = useState<number | null>(null);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('invoices.title') }]}
        title={t('invoices.title')}
        subtitle={total == null ? t('invoices.subtitle') : t('invoices.count', { count: total })}
        actions={
          can('invoicing.invoice.write') ? (
            <Button icon={Plus} href="/invoicing/invoices/new">
              {t('invoices.new')}
            </Button>
          ) : undefined
        }
      />
      <InvoicesList onTotal={setTotal} />
    </div>
  );
}
