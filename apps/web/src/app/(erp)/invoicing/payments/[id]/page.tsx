'use client';

import { useParams } from 'next/navigation';
import { PaymentDetailView } from '@/components/payments/payment-detail';

export default function PaymentPage() {
  const { id } = useParams<{ id: string }>();
  return <PaymentDetailView id={id} />;
}
