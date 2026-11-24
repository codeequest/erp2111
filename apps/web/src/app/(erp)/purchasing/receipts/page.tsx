'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PackageCheck, Search, SlidersHorizontal } from 'lucide-react';
import clsx from 'clsx';
import type { GrListItem, Paginated, SupplierListItem } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { linkClass, useReceivingError } from '@/components/receiving/ui';

export default function GoodsReceiptsPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const errorText = useReceivingError();
  const { can } = useAuth();
  const canReadSuppliers = can('purchasing.supplier.read');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [purchaseOrderId, setPurchaseOrderId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const [data, setData] = useState<Paginated<GrListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The purchase order page links here with ?purchaseOrderId=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setPurchaseOrderId(q.get('purchaseOrderId') ?? '');
    setSupplierId(q.get('supplierId') ?? '');
  }, []);

  useEffect(() => {
    if (!canReadSuppliers) return;
    api<Paginated<SupplierListItem>>('/purchasing/suppliers?status=all&pageSize=100')
      .then((r) => setSuppliers(r.items))
      .catch(() => setSuppliers([]));
  }, [canReadSuppliers]);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (search) params.set('search', search);
    if (supplierId) params.set('supplierId', supplierId);
    if (purchaseOrderId) params.set('purchaseOrderId', purchaseOrderId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    setLoading(true);
    api<Paginated<GrListItem>>(`/purchasing/receipts?${params}`)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [search, supplierId, purchaseOrderId, from, to, page, pageSize, errorText]);

  const filtered = Boolean(search || supplierId || purchaseOrderId || from || to);
  const resetPage = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };

  const columns: DataTableColumn<GrListItem>[] = [
    {
      key: 'number',
      header: t('receipts.fields.number'),
      cell: (r) => (
        <Link href={`/purchasing/receipts/${r.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          <span dir="ltr" className="whitespace-nowrap">
            {r.number}
          </span>
        </Link>
      ),
    },
    {
      key: 'po',
      header: t('receipts.fields.purchaseOrder'),
      cell: (r) => (
        <span dir="ltr" className="whitespace-nowrap">
          {r.purchaseOrder.number}
        </span>
      ),
    },
    { key: 'supplier', header: t('receipts.fields.supplier'), cell: (r) => r.supplier.name },
    {
      key: 'date',
      header: t('receipts.fields.receivedAt'),
      cell: (r) => <span className="whitespace-nowrap">{f.date(r.receivedAt)}</span>,
    },
    {
      key: 'warehouse',
      header: t('receipts.fields.warehouse'),
      className: 'hidden lg:table-cell',
      cell: (r) => <span dir="ltr">{r.warehouse.code}</span>,
    },
    {
      key: 'lines',
      header: t('receipts.fields.lines'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (r) => <span className="tabular-nums">{r.lineCount}</span>,
    },
    {
      key: 'value',
      header: t('receipts.fields.value'),
      align: 'end',
      cell: (r) => <span className="font-medium tabular-nums">{f.money(r.totalValue)}</span>,
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[{ label: t('receipts.title') }]}
        title={t('receipts.title')}
        subtitle={data ? t('receipts.count', { count: data.total }) : t('receipts.subtitle')}
        actions={
          <Button variant="secondary" href="/purchasing/orders">
            {t('receipts.openOrders')}
          </Button>
        }
      />

      <Card>
        <div className="p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="gr-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="gr-filters"
          className={clsx(
            'flex-col gap-3 p-4 md:flex md:flex-row md:flex-wrap md:items-end',
            filtersOpen ? 'flex' : 'hidden',
          )}
        >
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('receipts.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          {canReadSuppliers && (
            <Field label={t('receipts.fields.supplier')} className="w-full md:w-56">
              <Select value={supplierId} onChange={(e) => resetPage(setSupplierId)(e.target.value)}>
                <option value="">{t('receipts.allSuppliers')}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t('receipts.from')} className="w-full md:w-44">
            <Input type="date" value={from} onChange={(e) => resetPage(setFrom)(e.target.value)} />
          </Field>
          <Field label={t('receipts.to')} className="w-full md:w-44">
            <Input type="date" value={to} onChange={(e) => resetPage(setTo)(e.target.value)} />
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setSupplierId('');
                setPurchaseOrderId('');
                setFrom('');
                setTo('');
                setPage(1);
              }}
            >
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        <DataTable
          caption={t('receipts.title')}
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          onRowClick={(r) => router.push(`/purchasing/receipts/${r.id}`)}
          empty={
            filtered ? (
              <EmptyState icon={PackageCheck} module="purchasing" title={tc('table.emptyFiltered')} />
            ) : (
              <EmptyState
                icon={PackageCheck}
                module="purchasing"
                title={t('receipts.emptyTitle')}
                description={t('receipts.emptyBody')}
              />
            )
          }
        />
        {data && data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
          />
        )}
      </Card>
    </div>
  );
}
