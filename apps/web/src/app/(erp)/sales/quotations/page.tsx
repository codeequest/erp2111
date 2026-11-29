'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, PageHeader } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { OrdersList } from '@/components/sales/orders-list';

export default function QuotationsPage() {
  const t = useT('sales');
  const { can } = useAuth();
  const [total, setTotal] = useState<number | null>(null);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('quotations.title') }]}
        title={t('quotations.title')}
        subtitle={total == null ? t('quotations.subtitle') : t('quotations.count', { count: total })}
        actions={
          can('sales.order.write') && (
            <Button icon={Plus} href="/sales/quotations/new">
              {t('quotations.new')}
            </Button>
          )
        }
      />
      <OrdersList kind="quotation" onTotal={setTotal} />
    </div>
  );
}
