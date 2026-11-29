'use client';

import { use, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';

/** Quotations and orders share one detail page. */
export default function QuotationRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => router.replace(`/sales/orders/${id}`), [id, router]);
  return <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" />;
}
