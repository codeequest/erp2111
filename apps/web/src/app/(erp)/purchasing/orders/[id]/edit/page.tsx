'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { PoDetail } from '@erp/shared';
import { Alert, Button, Spinner } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { PoForm } from '@/components/purchasing/po-form';
import { usePurchasingError } from '@/components/purchasing/ui';

export default function EditPurchaseOrderPage() {
  const t = useT('purchasing');
  const tc = useT('common');
  const errorText = usePurchasingError();
  const { id } = useParams<{ id: string }>();
  const [po, setPo] = useState<PoDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PoDetail>(`/purchasing/orders/${id}`)
      .then(setPo)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!po) return <Spinner label={tc('labels.loading')} />;
  if (!po.canEdit) {
    return (
      <div className="mx-auto max-w-screen-md space-y-4">
        <Alert tone="info">{t('orders.notEditable')}</Alert>
        <Button variant="secondary" href={`/purchasing/orders/${po.id}`}>
          {tc('actions.back')}
        </Button>
      </div>
    );
  }
  return <PoForm initial={po} />;
}
