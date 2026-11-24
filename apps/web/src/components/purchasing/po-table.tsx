'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PoListItem } from '@erp/shared';
import { DataTable, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { linkClass, PoStatusBadge } from './ui';

/** Purchase orders table (orders list and supplier page). */
export function PoTable({
  rows,
  loading,
  empty,
  showSupplier = true,
  caption,
}: {
  rows: PoListItem[];
  loading?: boolean;
  empty?: React.ReactNode;
  showSupplier?: boolean;
  caption?: string;
}) {
  const t = useT('purchasing');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();

  const columns: DataTableColumn<PoListItem>[] = [
    {
      key: 'number',
      header: t('orders.fields.number'),
      cell: (o) => (
        <Link href={`/purchasing/orders/${o.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          <span dir="ltr" className="whitespace-nowrap">{o.number}</span>
        </Link>
      ),
    },
    ...(showSupplier
      ? [
          {
            key: 'supplier',
            header: t('orders.fields.supplier'),
            cell: (o: PoListItem) => o.supplier.name,
          },
        ]
      : []),
    {
      key: 'orderDate',
      header: t('orders.fields.orderDate'),
      cell: (o) => <span className="whitespace-nowrap">{f.date(o.orderDate)}</span>,
    },
    {
      key: 'expectedDate',
      header: t('orders.fields.expectedDate'),
      className: 'hidden lg:table-cell',
      cell: (o) => <span className="whitespace-nowrap">{f.date(o.expectedDate)}</span>,
    },
    {
      key: 'warehouse',
      header: t('orders.fields.warehouse'),
      className: 'hidden xl:table-cell',
      cell: (o) => <span dir="ltr">{o.warehouse.code}</span>,
    },
    {
      key: 'lines',
      header: t('orders.fields.lines'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (o) => <span className="tabular-nums">{o.lineCount}</span>,
    },
    {
      key: 'total',
      header: t('orders.fields.total'),
      align: 'end',
      cell: (o) => <span className="font-medium tabular-nums">{f.money(o.total)}</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      cell: (o) => <PoStatusBadge status={o.status} />,
    },
  ];

  return (
    <DataTable
      caption={caption ?? t('orders.title')}
      columns={columns}
      rows={rows}
      rowKey={(o) => o.id}
      loading={loading}
      onRowClick={(o) => router.push(`/purchasing/orders/${o.id}`)}
      empty={empty}
    />
  );
}
