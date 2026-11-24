'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Receipt, Search } from 'lucide-react';
import {
  INVOICE_STATUSES,
  type InvoiceListItem,
  type InvoiceSortField,
  type InvoiceStatus,
  type InvoiceTypeFilter,
  type Paginated,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Input,
  Pagination,
  Select,
  type DataTableColumn,
  type SortState,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { InvoiceStatusBadge, useInvoiceError } from './shared';

export function InvoicesList({ onTotal }: { onTotal?: (total: number) => void }) {
  const t = useT('invoicing');
  const tc = useT('common');
  const f = useFormat();
  const router = useRouter();
  const errorText = useInvoiceError();
  const { can } = useAuth();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<InvoiceTypeFilter | ''>('');
  const [status, setStatus] = useState<InvoiceStatus | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortState>({ key: 'createdAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<Paginated<InvoiceListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ sort: sort.key, order: sort.dir, page: String(page), pageSize: String(pageSize) });
    if (search) params.set('search', search);
    if (type) params.set('type', type);
    if (status) params.set('status', status);
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);
    setLoading(true);
    api<Paginated<InvoiceListItem>>(`/invoicing/invoices?${params}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
        onTotal?.(res.total);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [search, type, status, dateFrom, dateTo, sort, page, pageSize, errorText, onTotal]);

  const filtered = Boolean(search || type || status || dateFrom || dateTo);
  const href = (i: InvoiceListItem) => `/invoicing/invoices/${i.id}`;

  const columns: DataTableColumn<InvoiceListItem>[] = [
    {
      key: 'number',
      header: t('invoices.list.number'),
      sortable: true,
      cell: (i) => (
        <div>
          <Link
            href={href(i)}
            onClick={(e) => e.stopPropagation()}
            dir="ltr"
            className="rounded font-medium text-slate-900 hover:text-mod-invoicing-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {i.number}
          </Link>
          {i.originalInvoice && (
            <div className="text-xs text-slate-500">
              {t('invoices.list.creditOf')} <span dir="ltr">{i.originalInvoice.number}</span>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'type',
      header: t('invoices.list.type'),
      className: 'hidden md:table-cell',
      cell: (i) => (
        <span className={i.type === 'CUSTOMER_CREDIT_NOTE' ? 'font-medium text-mod-invoicing-strong' : undefined}>
          {t(`type.${i.type}`)}
        </span>
      ),
    },
    { key: 'customer', header: t('invoices.list.customer'), cell: (i) => i.customer.name },
    {
      key: 'issueDate',
      header: t('invoices.list.date'),
      sortable: true,
      className: 'hidden sm:table-cell',
      cell: (i) => f.date(i.issueDate),
    },
    {
      key: 'dueDate',
      header: t('invoices.list.dueDate'),
      sortable: true,
      className: 'hidden lg:table-cell',
      cell: (i) => (i.type === 'CUSTOMER_INVOICE' ? f.date(i.dueDate) : '—'),
    },
    {
      key: 'order',
      header: t('invoices.list.order'),
      className: 'hidden xl:table-cell',
      cell: (i) => (i.salesOrder ? <span dir="ltr">{i.salesOrder.number}</span> : '—'),
    },
    {
      key: 'total',
      header: tc('labels.total'),
      sortable: true,
      align: 'end',
      cell: (i) => (
        <span dir="ltr" className="font-medium">
          {i.type === 'CUSTOMER_CREDIT_NOTE' ? '−' : ''}
          {f.money(i.total)}
        </span>
      ),
    },
    {
      key: 'due',
      header: t('invoices.list.due'),
      align: 'end',
      className: 'hidden md:table-cell',
      cell: (i) =>
        i.type === 'CUSTOMER_INVOICE' && (i.status === 'POSTED' || i.status === 'PARTIALLY_PAID') ? f.money(i.amountDue) : <span className="text-slate-400">—</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      cell: (i) => <InvoiceStatusBadge status={i.status} overdue={i.overdue} />,
    },
  ];

  function reset() {
    setSearchInput('');
    setSearch('');
    setType('');
    setStatus('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-end">
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('invoices.list.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={t('invoices.list.type')} className="w-full md:w-52">
            <Select
              value={type}
              onChange={(e) => {
                setType(e.target.value as InvoiceTypeFilter | '');
                setPage(1);
              }}
            >
              <option value="">{t('invoices.list.allTypes')}</option>
              <option value="invoice">{t('invoices.list.typeInvoice')}</option>
              <option value="credit_note">{t('invoices.list.typeCreditNote')}</option>
            </Select>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-48">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as InvoiceStatus | '');
                setPage(1);
              }}
            >
              <option value="">{t('invoices.list.allStatuses')}</option>
              {INVOICE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('invoices.list.dateFrom')} className="w-full md:w-40">
            <Input type="date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
          </Field>
          <Field label={t('invoices.list.dateTo')} className="w-full md:w-40">
            <Input type="date" value={dateTo} min={dateFrom || undefined} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
          </Field>
          {filtered && (
            <Button variant="ghost" onClick={reset}>
              {tc('actions.reset')}
            </Button>
          )}
        </div>
      </Card>

      {error && <Alert tone="error">{error}</Alert>}

      <Card className="overflow-hidden">
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(i) => i.id}
          loading={loading && !data}
          sort={sort}
          onSortChange={(s) => {
            setSort({ key: s.key as InvoiceSortField, dir: s.dir });
            setPage(1);
          }}
          onRowClick={(i) => router.push(href(i))}
          empty={
            <EmptyState
              icon={Receipt}
              module="invoicing"
              title={filtered ? tc('table.emptyFiltered') : t('invoices.list.emptyTitle')}
              description={filtered ? undefined : t('invoices.list.emptyHint')}
              action={
                !filtered && can('invoicing.invoice.write') ? (
                  <Button icon={Plus} href="/invoicing/invoices/new">
                    {t('invoices.new')}
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {data && data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </Card>
    </div>
  );
}
