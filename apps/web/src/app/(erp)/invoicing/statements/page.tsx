'use client';

import { Suspense } from 'react';
import { PageSpinner } from '@/components/payments/shared';
import { StatementView } from '@/components/payments/statement-view';

export default function StatementsPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <StatementView />
    </Suspense>
  );
}
