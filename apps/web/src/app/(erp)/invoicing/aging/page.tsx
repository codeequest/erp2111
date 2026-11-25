'use client';

import { Suspense } from 'react';
import { PageSpinner } from '@/components/payments/shared';
import { AgingView } from '@/components/payments/aging-view';

export default function AgingPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <AgingView />
    </Suspense>
  );
}
