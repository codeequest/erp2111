'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Undo2 } from 'lucide-react';
import type { RetListItem } from '@erp/shared';
import { Button, PageHeader, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { useAuth } from '@/lib/auth';
import { DocList } from '@/components/deliveries/doc-list';
import { linkClass } from '@/components/deliveries/ui';

export default function CustomerReturnsPage() {
  const t = useT('deliveries');
  const f = useFormat();
  const router = useRouter();
  const { can } = useAuth();
  const [total, setTotal] = useState<number | null>(null);
  const canCreate = can('sales.return.create');

  const columns: DataTableColumn<RetListItem>[] = [
    {
      key: 'number',
      header: t('returns.fields.number'),
      cell: (r) => (
        <Link href={`/sales/returns/${r.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          <span dir="ltr" className="whitespace-nowrap">
            {r.number}
          </span>
        </Link>
      ),
    },
    {
      key: 'order',
      header: t('returns.fields.salesOrder'),
      className: 'hidden sm:table-cell',
      cell: (r) => (
        <span dir="ltr" className="whitespace-nowrap">
          {r.salesOrder?.number ?? '—'}
        </span>
      ),
    },
    { key: 'customer', header: t('returns.fields.customer'), cell: (r) => <bdi>{r.customer.name}</bdi> },
    {
      key: 'date',
      header: t('returns.fields.returnedAt'),
      className: 'hidden sm:table-cell',
      cell: (r) => <span className="whitespace-nowrap">{f.date(r.returnedAt)}</span>,
    },
    {
      key: 'reason',
      header: t('returns.fields.reason'),
      className: 'hidden lg:table-cell',
      cell: (r) => <span className="line-clamp-1 max-w-64 text-slate-600">{r.reason ?? '—'}</span>,
    },
    {
      key: 'credit',
      header: t('returns.fields.creditNote'),
      className: 'hidden md:table-cell',
      cell: (r) =>
        r.creditNote ? (
          <span dir="ltr" className="whitespace-nowrap">
            {r.creditNote.number}
          </span>
        ) : (
          <span className="text-slate-500">—</span>
        ),
    },
    {
      key: 'total',
      header: t('returns.fields.total'),
      align: 'end',
      cell: (r) => <span className="font-medium tabular-nums">{f.money(r.total)}</span>,
    },
  ];

  const newButton = canCreate ? (
    <Button icon={Plus} href="/sales/returns/new">
      {t('returns.new')}
    </Button>
  ) : undefined;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('returns.title') }]}
        title={t('returns.title')}
        subtitle={total == null ? t('returns.subtitle') : t('returns.count', { count: total })}
        actions={newButton}
      />
      <DocList<RetListItem>
        endpoint="/sales/returns"
        columns={columns}
        searchPlaceholder={t('returns.searchPlaceholder')}
        caption={t('returns.title')}
        emptyIcon={Undo2}
        emptyTitle={t('returns.emptyTitle')}
        emptyBody={t('returns.emptyBody')}
        emptyAction={newButton}
        onRowClick={(r) => router.push(`/sales/returns/${r.id}`)}
        onTotal={setTotal}
      />
    </div>
  );
}
