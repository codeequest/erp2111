'use client';

import { useRouter } from 'next/navigation';
import { Alert, PageHeader, useToast } from '@/components/ui';
import { useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { ProductForm } from '@/components/products/product-form';

export default function NewProductPage() {
  const t = useT('products');
  const tc = useT('common');
  const toast = useToast();
  const router = useRouter();
  const { can } = useAuth();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        module="inventory"
        breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: tc('actions.new') }]}
        title={t('new')}
      />
      {can('inventory.product.write') ? (
        <ProductForm
          cancelHref="/inventory/products"
          onSaved={(p) => {
            toast.success(tc('toast.created'), p.name);
            router.push(`/inventory/products/${p.id}`);
          }}
        />
      ) : (
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      )}
    </div>
  );
}
