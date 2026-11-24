'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { BillDetail } from '@erp/shared';
import { Alert, Button, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { BillForm } from '@/components/receiving/bill-form';
import { useReceivingError } from '@/components/receiving/ui';

export default function EditBillPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const errorText = useReceivingError();
  const { id } = useParams<{ id: string }>();
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<BillDetail>(`/invoicing/bills/${id}`)
      .then(setBill)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!bill) return <Spinner label={tc('labels.loading')} />;
  if (!bill.canEdit) {
    return (
      <div className="mx-auto max-w-screen-md space-y-4">
        <Alert tone="info">{t('bills.lockedAlert')}</Alert>
        <Button variant="secondary" href={`/invoicing/bills/${bill.id}`}>
          {tc('actions.back')}
        </Button>
      </div>
    );
  }
  return <BillForm initial={bill} />;
}
