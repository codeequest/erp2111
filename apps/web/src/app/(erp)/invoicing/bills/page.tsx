'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, ReceiptText, Search, SlidersHorizontal } from 'lucide-react';
import clsx from 'clsx';
import {
  BILL_STATUSES,
  type BillListItem,
  type BillStatus,
  type Paginated,
  type SupplierListItem,
} from '@erp/shared';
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
import { BillStatusBadge, linkClass, useBillNumber, useReceivingError } from '@/components/receiving/ui';

export default function SupplierBillsPage() {
  const t = useT('receiving');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const errorText = useReceivingError();
  const billNumber = useBillNumber();
  const { can } = useAuth();
  const canWrite = can('invoicing.bill.write');
  const canReadSuppliers = can('purchasing.supplier.read');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<BillStatus | ''>('');
  const [supplierId, setSupplierId] = useState('');
  const [purchaseOrderId, setPurchaseOrderId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierListItem[]>([]);
  const [data, setData] = useState<Paginated<BillListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setSupplierId(q.get('supplierId') ?? '');
    setPurchaseOrderId(q.get('purchaseOrderId') ?? '');
    const st = q.get('status');
    if (st && (BILL_STATUSES as readonly string[]).includes(st)) setStatus(st as BillStatus);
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
    if (status) params.set('status', status);
    if (supplierId) params.set('supplierId', supplierId);
    if (purchaseOrderId) params.set('purchaseOrderId', purchaseOrderId);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    setLoading(true);
    api<Paginated<BillListItem>>(`/invoicing/bills?${params}`)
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
  }, [search, status, supplierId, purchaseOrderId, from, to, page, pageSize, errorText]);

  const filtered = Boolean(search || status || supplierId || purchaseOrderId || from || to);
  const resetPage = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  const columns: DataTableColumn<BillListItem>[] = [
    {
      key: 'number',
      header: t('bills.fields.number'),
      cell: (b) => (
        <Link href={`/invoicing/bills/${b.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          <span dir={b.number ? 'ltr' : undefined} className={clsx('whitespace-nowrap', !b.number && 'italic text-slate-500')}>
            {billNumber(b.number)}
          </span>
        </Link>
      ),
    },
    { key: 'supplier', header: t('bills.fields.supplier'), cell: (b) => b.supplier.name },
    {
      key: 'ref',
      header: t('bills.fields.supplierRef'),
      className: 'hidden lg:table-cell',
      cell: (b) => (b.supplierRef ? <span dir="ltr">{b.supplierRef}</span> : '—'),
    },
    {
      key: 'po',
      header: t('bills.fields.purchaseOrder'),
      className: 'hidden xl:table-cell',
      cell: (b) => (b.purchaseOrder ? <span dir="ltr" className="whitespace-nowrap">{b.purchaseOrder.number}</span> : '—'),
    },
    {
      key: 'issueDate',
      header: t('bills.fields.issueDate'),
      cell: (b) => <span className="whitespace-nowrap">{f.date(b.issueDate)}</span>,
    },
    {
      key: 'dueDate',
      header: t('bills.fields.dueDate'),
      className: 'hidden md:table-cell',
      cell: (b) => <span className="whitespace-nowrap">{f.date(b.dueDate)}</span>,
    },
    {
      key: 'total',
      header: t('bills.fields.total'),
      align: 'end',
      cell: (b) => <span className="font-medium tabular-nums">{f.money(b.total)}</span>,
    },
    {
      key: 'balance',
      header: t('bills.fields.balance'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (b) => (
        <span className="tabular-nums">{b.status === 'DRAFT' || b.status === 'CANCELLED' ? '—' : f.money(b.balance)}</span>
      ),
    },
    { key: 'status', header: tc('labels.status'), cell: (b) => <BillStatusBadge status={b.status} /> },
  ];

  const newButton = canWrite && (
    <Button icon={Plus} href="/invoicing/bills/new">
      {t('bills.new')}
    </Button>
  );

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="invoicing"
        breadcrumbs={[{ label: t('bills.title') }]}
        title={t('bills.title')}
        subtitle={data ? t('bills.count', { count: data.total }) : t('bills.subtitle')}
        actions={newButton}
      />

      <Card>
        <div className="p-4 md:hidden">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-expanded={filtersOpen}
            aria-controls="bill-filters"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {filtersOpen ? tc('actions.hideFilters') : tc('actions.showFilters')}
          </Button>
        </div>
        <div
          id="bill-filters"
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
                placeholder={t('bills.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-48">
            <Select value={status} onChange={(e) => resetPage(setStatus)(e.target.value as BillStatus | '')}>
              <option value="">{t('bills.allStatuses')}</option>
              {BILL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`bills.statuses.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          {canReadSuppliers && (
            <Field label={t('bills.fields.supplier')} className="w-full md:w-56">
              <Select value={supplierId} onChange={(e) => resetPage(setSupplierId)(e.target.value)}>
                <option value="">{t('bills.allSuppliers')}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t('bills.from')} className="w-full md:w-44">
            <Input type="date" value={from} onChange={(e) => resetPage(setFrom)(e.target.value)} />
          </Field>
          <Field label={t('bills.to')} className="w-full md:w-44">
            <Input type="date" value={to} onChange={(e) => resetPage(setTo)(e.target.value)} />
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setStatus('');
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
          caption={t('bills.title')}
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(b) => b.id}
          loading={loading && !data}
          onRowClick={(b) => router.push(`/invoicing/bills/${b.id}`)}
          empty={
            filtered ? (
              <EmptyState icon={ReceiptText} module="invoicing" title={tc('table.emptyFiltered')} />
            ) : (
              <EmptyState
                icon={ReceiptText}
                module="invoicing"
                title={t('bills.emptyTitle')}
                description={t('bills.emptyBody')}
                action={newButton}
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
