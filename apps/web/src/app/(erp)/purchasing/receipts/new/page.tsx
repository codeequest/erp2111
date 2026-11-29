'use client';

import { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { ReceiptForm } from '@/components/receiving/receipt-form';

/** /purchasing/receipts/new?purchaseOrderId=… (opened from the purchase order page). */
export default function NewReceiptPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const { can } = useAuth();
  const [poId, setPoId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setPoId(new URLSearchParams(window.location.search).get('purchaseOrderId'));
  }, []);

  if (poId === undefined) return <Spinner label={tc('labels.loading')} />;
  if (!can('purchasing.receipt.create')) return <Alert tone="error">{tc('errors.forbidden')}</Alert>;
  if (!poId) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="purchasing"
          breadcrumbs={[{ label: t('receipts.title'), href: '/purchasing/receipts' }]}
          title={t('receipts.title')}
        />
        <EmptyState
          icon={ClipboardList}
          module="purchasing"
          title={t('receipts.emptyTitle')}
          description={t('receipts.emptyBody')}
          action={
            <Button variant="secondary" href="/purchasing/orders?status=CONFIRMED">
              {t('receipts.openOrders')}
            </Button>
          }
        />
      </div>
    );
  }
  return <ReceiptForm purchaseOrderId={poId} />;
}
