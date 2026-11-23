'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { StockMovePage, StockMoveTypeCode } from '@erp/shared';
import { Card, CardHeader, DataTable, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import type { StockMoveRow } from '@erp/shared';

/** Last moves of one type (adjustments / transfers screens), refreshed when `reloadKey` changes. */
export function RecentMoves({
  type,
  title,
  reloadKey,
}: {
  type: StockMoveTypeCode;
  title: string;
  reloadKey: number;
}) {
  const t = useT('stock');
  const f = useFormat();
  const [rows, setRows] = useState<StockMoveRow[] | null>(null);

  useEffect(() => {
    api<StockMovePage>(`/inventory/stock/moves?type=${type}&pageSize=10`)
      .then((r) => setRows(r.items))
      .catch(() => setRows([]));
  }, [type, reloadKey]);

  const columns: DataTableColumn<StockMoveRow>[] = [
    {
      key: 'date',
      header: t('fields.date'),
      cell: (m) => <span className="whitespace-nowrap tabular-nums text-slate-600">{f.dateTime(m.createdAt)}</span>,
    },
    {
      key: 'reference',
      header: t('fields.reference'),
      cell: (m) =>
        m.reference ? (
          <Link
            dir="ltr"
            href={`/inventory/ledger?reference=${encodeURIComponent(m.reference)}`}
            className="rounded font-mono text-xs text-mod-inventory-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {m.reference}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      key: 'product',
      header: t('fields.product'),
      cell: (m) => <span className="font-medium text-slate-900">{m.productName}</span>,
    },
    { key: 'warehouse', header: t('fields.warehouse'), cell: (m) => <span dir="ltr">{m.warehouseCode}</span> },
    {
      key: 'quantity',
      header: t('fields.quantity'),
      align: 'end',
      cell: (m) => (
        <span dir="ltr" className="tabular-nums">
          {m.quantity.startsWith('-') ? '' : '+'}
          {f.qty(m.quantity)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: t('fields.reason'),
      className: 'hidden md:table-cell',
      cell: (m) => <span className="text-slate-600">{m.reason ?? '—'}</span>,
    },
  ];

  return (
    <Card>
      <CardHeader title={title} />
      <DataTable columns={columns} rows={rows ?? []} rowKey={(m) => m.id} loading={rows === null} caption={title} />
    </Card>
  );
}
