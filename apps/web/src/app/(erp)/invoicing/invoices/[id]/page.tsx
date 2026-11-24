'use client';

import { useParams } from 'next/navigation';
import { InvoiceDetailView } from '@/components/invoicing/invoice-detail';

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  return <InvoiceDetailView id={id} />;
}
