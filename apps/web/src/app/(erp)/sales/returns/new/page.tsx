'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { ReturnForm } from '@/components/deliveries/return-form';
import { OrderPicker } from '@/components/deliveries/order-picker';
import { readQuery } from '@/components/deliveries/ui';

/** /sales/returns/new?salesOrderId=… — without an order, pick one first. */
export default function NewReturnPage() {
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
  if (!can('sales.return.create')) return <Alert tone="error">{tc('errors.forbidden')}</Alert>;
  if (orderId) return <ReturnForm key={orderId} salesOrderId={orderId} />;
  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('returns.title'), href: '/sales/returns' }, { label: t('returns.new') }]}
        title={t('returns.new')}
      />
      <OrderPicker
        statuses={['PARTIALLY_DELIVERED', 'DELIVERED']}
        title={t('returns.pick.title')}
        subtitle={t('returns.pick.subtitle')}
        searchPlaceholder={t('returns.pick.searchPlaceholder')}
        emptyText={t('returns.pick.empty')}
        actionLabel={t('returns.pick.choose')}
        onPick={(id) => {
          router.push(`/sales/returns/new?salesOrderId=${id}`);
          setOrderId(id);
        }}
      />
    </div>
  );
}
