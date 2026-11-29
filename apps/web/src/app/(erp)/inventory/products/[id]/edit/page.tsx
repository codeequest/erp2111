'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { ProductDetail } from '@erp/shared';
import { Alert, PageHeader, Spinner, useToast } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ProductForm } from '@/components/products/product-form';
import { useErrorText } from '@/components/products/ui';

export default function EditProductPage() {
  const t = useT('products');
  const tc = useT('common');
  const toast = useToast();
  const errorText = useErrorText();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { can } = useAuth();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProductDetail>(`/inventory/products/${id}`)
      .then(setProduct)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  const detailHref = `/inventory/products/${id}`;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[
          { label: t('title'), href: '/inventory/products' },
          { label: product?.name ?? '…', href: detailHref },
          { label: tc('actions.edit') },
        ]}
        title={t('edit')}
      />
      {!can('inventory.product.write') ? (
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      ) : error ? (
        <Alert tone="error">{error}</Alert>
      ) : !product ? (
        <div className="grid place-items-center py-16">
          <Spinner label={tc('labels.loading')} />
        </div>
      ) : (
        <ProductForm
          product={product}
          cancelHref={detailHref}
          onSaved={() => {
            toast.success(tc('toast.saved'));
            router.push(detailHref);
          }}
        />
      )}
    </div>
  );
}
