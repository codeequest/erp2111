'use client';

import { useEffect, useState } from 'react';
import { ClipboardList, Search } from 'lucide-react';
import type { Paginated, SalesOrderListItem, SalesOrderStatus } from '@erp/shared';
import { Alert, Button, Card, CardHeader, DataTable, EmptyState, Field, Input, type DataTableColumn } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { SalesStatusBadge, useDeliveryError } from './ui';

/**
 * Picks the sales order a delivery / return is made from, when the page is opened
 * without ?salesOrderId=. Lists the orders in the given statuses (most recent first).
 */
export function OrderPicker({
  statuses,
  title,
  subtitle,
  searchPlaceholder,
  emptyText,
  actionLabel,
  onPick,
}: {
  statuses: SalesOrderStatus[];
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  emptyText: string;
  actionLabel: string;
  onPick: (orderId: string) => void;
}) {
  const t = useT('deliveries');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useDeliveryError();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<SalesOrderListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const statusKey = statuses.join(',');

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    // The order list filters on one status at a time: one request per status, merged.
    Promise.all(
      statusKey.split(',').map((status) => {
        const q = new URLSearchParams({ kind: 'order', status, pageSize: '50', sort: 'orderDate', order: 'desc' });
        if (search) q.set('search', search);
        return api<Paginated<SalesOrderListItem>>(`/sales/orders?${q}`);
      }),
    )
      .then((pages) => {
        if (cancelled) return;
        setRows(pages.flatMap((p) => p.items).sort((a, b) => b.orderDate.localeCompare(a.orderDate)));
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setRows([]);
        setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
  }, [statusKey, search, errorText]);

  const columns: DataTableColumn<SalesOrderListItem>[] = [
    {
      key: 'number',
      header: t('deliveries.fields.salesOrder'),
      cell: (o) => (
        <span dir="ltr" className="font-medium whitespace-nowrap text-slate-900">
          {o.number}
        </span>
      ),
    },
    { key: 'customer', header: t('deliveries.fields.customer'), cell: (o) => <bdi>{o.customer.name}</bdi> },
    {
      key: 'date',
      header: tc('labels.date'),
      className: 'hidden sm:table-cell',
      cell: (o) => <span className="whitespace-nowrap">{f.date(o.orderDate)}</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      className: 'hidden md:table-cell',
      cell: (o) => <SalesStatusBadge status={o.status} />,
    },
    {
      key: 'action',
      header: <span className="sr-only">{tc('labels.actions')}</span>,
      align: 'end',
      cell: (o) => (
        <Button size="sm" variant="secondary" onClick={() => onPick(o.id)}>
          {actionLabel}
        </Button>
      ),
    },
  ];

  return (
    <Card className="overflow-hidden">
      <CardHeader title={title} description={subtitle} />
      <div className="px-4 pb-4 sm:px-5">
        <Field label={tc('actions.search')} className="w-full md:max-w-sm">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={searchPlaceholder}
              className="ps-9"
            />
          </div>
        </Field>
      </div>
      {error && (
        <div className="px-4 pb-4 sm:px-5">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <DataTable
        caption={title}
        columns={columns}
        rows={rows ?? []}
        rowKey={(o) => o.id}
        loading={rows === null}
        empty={<EmptyState icon={ClipboardList} module="sales" title={emptyText} />}
      />
    </Card>
  );
}
