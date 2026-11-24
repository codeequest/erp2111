'use client';

import { useEffect, useState } from 'react';
import { Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { BillForm } from '@/components/receiving/bill-form';

/** /invoicing/bills/new, optionally ?purchaseOrderId=… to start from a purchase order. */
export default function NewBillPage() {
  const tc = useT('common');
  const [poId, setPoId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setPoId(new URLSearchParams(window.location.search).get('purchaseOrderId'));
  }, []);

  if (poId === undefined) return <Spinner label={tc('labels.loading')} />;
  return <BillForm purchaseOrderId={poId} />;
}
