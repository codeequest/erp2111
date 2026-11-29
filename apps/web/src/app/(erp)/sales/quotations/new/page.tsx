'use client';

import { use } from 'react';
import { QuotationEditor } from '@/components/sales/quotation-editor';

export default function NewQuotationPage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string }>;
}) {
  const { customerId } = use(searchParams);
  return <QuotationEditor initialCustomerId={customerId} />;
}
