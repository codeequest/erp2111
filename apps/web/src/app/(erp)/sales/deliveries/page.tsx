'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Truck } from 'lucide-react';
import type { DnListItem } from '@erp/shared';
import { Button, PageHeader, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { DocList } from '@/components/deliveries/doc-list';
import { SalesStatusBadge, linkClass } from '@/components/deliveries/ui';

export default function DeliveriesPage() {
  const t = useT('deliveries');
  const f = useFormat();
  const router = useRouter();
  const { can } = useAuth();
  const [total, setTotal] = useState<number | null>(null);
  const canCreate = can('sales.delivery.create');

  const columns: DataTableColumn<DnListItem>[] = [
    {
      key: 'number',
      header: t('deliveries.fields.number'),
      cell: (r) => (
        <Link href={`/sales/deliveries/${r.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          <span dir="ltr" className="whitespace-nowrap">
            {r.number}
          </span>
        </Link>
      ),
    },
    {
      key: 'order',
      header: t('deliveries.fields.salesOrder'),
      className: 'hidden sm:table-cell',
      cell: (r) => (
        <span dir="ltr" className="whitespace-nowrap">
          {r.salesOrder.number}
        </span>
      ),
    },
    { key: 'customer', header: t('deliveries.fields.customer'), cell: (r) => <bdi>{r.customer.name}</bdi> },
    {
      key: 'date',
      header: t('deliveries.fields.deliveredAt'),
      cell: (r) => <span className="whitespace-nowrap">{f.date(r.deliveredAt)}</span>,
    },
    {
      key: 'status',
      header: t('deliveries.fields.orderStatus'),
      className: 'hidden sm:table-cell',
      cell: (r) => <SalesStatusBadge status={r.salesOrder.status} />,
    },
    {
      key: 'warehouse',
      header: t('deliveries.fields.warehouse'),
      className: 'hidden lg:table-cell',
      cell: (r) => <span dir="ltr">{r.warehouse.code}</span>,
    },
    {
      key: 'lines',
      header: t('deliveries.fields.lines'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (r) => <span className="tabular-nums">{r.lineCount}</span>,
    },
    {
      key: 'by',
      header: t('deliveries.fields.createdBy'),
      className: 'hidden xl:table-cell',
      cell: (r) => r.createdBy.fullName,
    },
  ];

  const newButton = canCreate ? (
    <Button icon={Plus} href="/sales/deliveries/new">
      {t('deliveries.new')}
    </Button>
  ) : undefined;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('deliveries.title') }]}
        title={t('deliveries.title')}
        subtitle={total == null ? t('deliveries.subtitle') : t('deliveries.count', { count: total })}
        actions={newButton}
      />
      <DocList<DnListItem>
        endpoint="/sales/deliveries"
        columns={columns}
        searchPlaceholder={t('deliveries.searchPlaceholder')}
        caption={t('deliveries.title')}
        emptyIcon={Truck}
        emptyTitle={t('deliveries.emptyTitle')}
        emptyBody={t('deliveries.emptyBody')}
        emptyAction={newButton}
        onRowClick={(r) => router.push(`/sales/deliveries/${r.id}`)}
        onTotal={setTotal}
      />
    </div>
  );
}
