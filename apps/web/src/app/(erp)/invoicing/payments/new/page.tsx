'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n';
import { PaymentForm } from '@/components/payments/payment-form';
import { PageSpinner } from '@/components/payments/shared';

function NewPayment() {
  const params = useSearchParams();
  const { can } = useAuth();
  const tc = useT('common');
  if (!can('invoicing.payment.record')) return <Alert tone="error">{tc('errors.forbidden')}</Alert>;
  return (
    <PaymentForm
      initialDirection={params.get('direction') === 'OUT' ? 'OUT' : 'IN'}
      initialPartnerCode={params.get('partner')}
      initialDocumentId={params.get('doc')}
    />
  );
}

export default function NewPaymentPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <NewPayment />
    </Suspense>
  );
}
