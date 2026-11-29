'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { DeliveryForm } from '@/components/deliveries/delivery-form';
import { OrderPicker } from '@/components/deliveries/order-picker';
import { readQuery } from '@/components/deliveries/ui';

/** /sales/deliveries/new?salesOrderId=… — without an order, pick one first. */
export default function NewDeliveryPage() {
  const t = useT('deliveries');
  const tc = useT('common');
  const router = useRouter();
  const { can } = useAuth();
  const [orderId, setOrderId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const sync = () => setOrderId(readQuery('salesOrderId'));
    sync();
    // Back / forward between the picker and the form.
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  if (orderId === undefined) return <Spinner label={tc('labels.loading')} />;
  if (!can('sales.delivery.create')) return <Alert tone="error">{tc('errors.forbidden')}</Alert>;
  if (orderId) return <DeliveryForm key={orderId} salesOrderId={orderId} />;
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('deliveries.title'), href: '/sales/deliveries' }, { label: t('deliveries.new') }]}
        title={t('deliveries.new')}
      />
      <OrderPicker
        statuses={['CONFIRMED', 'PARTIALLY_DELIVERED']}
        title={t('deliveries.pick.title')}
        subtitle={t('deliveries.pick.subtitle')}
        searchPlaceholder={t('deliveries.pick.searchPlaceholder')}
        emptyText={t('deliveries.pick.empty')}
        actionLabel={t('deliveries.pick.deliver')}
        onPick={(id) => {
          router.push(`/sales/deliveries/new?salesOrderId=${id}`);
          setOrderId(id);
        }}
      />
    </div>
  );
}
