'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/ui';
import { useT } from '@/i18n';
import { OrdersList } from '@/components/sales/orders-list';

export default function SalesOrdersPage() {
  const t = useT('sales');
  const [total, setTotal] = useState<number | null>(null);
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('orders.title') }]}
        title={t('orders.title')}
        subtitle={total == null ? t('orders.subtitle') : t('orders.count', { count: total })}
      />
      <OrdersList kind="order" onTotal={setTotal} />
    </div>
  );
}
