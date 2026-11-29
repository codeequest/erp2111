'use client';

import { use } from 'react';
import { QuotationEditor } from '@/components/sales/quotation-editor';

export default function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuotationEditor orderId={id} />;
}
