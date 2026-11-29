'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Plus, Search, Users } from 'lucide-react';
import type { CustomerListItem, CustomerStatusFilter, Paginated } from '@erp/shared';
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
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CustomerFormModal } from '@/components/sales/customer-form-modal';
import { useSalesError } from '@/components/sales/shared';

export default function CustomersPage() {
  const t = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useSalesError();
  const router = useRouter();
  const { can } = useAuth();
  const canWrite = can('sales.customer.write');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CustomerStatusFilter>('active');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<Paginated<CustomerListItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ status, page: String(page), pageSize: String(pageSize) });
    if (search) params.set('search', search);
    setLoading(true);
    api<Paginated<CustomerListItem>>(`/sales/customers?${params}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [search, status, page, pageSize, errorText]);

  const filtered = Boolean(search || status !== 'active');

  const columns: DataTableColumn<CustomerListItem>[] = [
    {
      key: 'code',
      header: t('customers.fields.code'),
      cell: (c) => (
        <span dir="ltr" className="font-mono text-xs text-slate-600">
          {c.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('customers.fields.name'),
      cell: (c) => (
        <Link
          href={`/sales/customers/${c.id}`}
          onClick={(e) => e.stopPropagation()}
          className="rounded font-medium text-slate-900 hover:text-mod-sales-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {c.name}
        </Link>
      ),
    },
    {
      key: 'contact',
      header: t('customers.contact'),
      className: 'hidden md:table-cell',
      cell: (c) => (
        <div dir="ltr" className="text-start text-xs text-slate-600">
          {c.email && <div>{c.email}</div>}
          {c.phone && <div>{c.phone}</div>}
          {!c.email && !c.phone && '—'}
        </div>
      ),
    },
    {
      key: 'creditLimit',
      header: t('customers.fields.creditLimit'),
      align: 'end',
      className: 'hidden lg:table-cell',
      cell: (c) => (c.creditLimit == null ? <span className="text-slate-500">{t('customers.fields.noLimit')}</span> : f.money(c.creditLimit)),
    },
    {
      key: 'balance',
      header: t('customers.fields.balance'),
      align: 'end',
      cell: (c) => {
        const over = c.creditLimit != null && Number(c.balance) > Number(c.creditLimit);
        return (
          <span className={clsx('font-medium', over ? 'text-red-700' : 'text-slate-900')} title={over ? t('customers.overLimit') : undefined}>
            {f.money(c.balance)}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: tc('labels.status'),
      className: 'hidden sm:table-cell',
      cell: (c) => <StatusBadge status={c.isActive ? 'active' : 'inactive'} />,
    },
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[{ label: t('customers.title') }]}
        title={t('customers.title')}
        subtitle={data ? t('customers.count', { count: data.total }) : t('customers.subtitle')}
        actions={
          canWrite && (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              {t('customers.new')}
            </Button>
          )
        }
      />

      <Card>
        <div className="flex flex-col gap-3 p-4 md:flex-row md:items-end">
          <Field label={tc('actions.search')} className="w-full md:max-w-xs">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('customers.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-40">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as CustomerStatusFilter);
                setPage(1);
              }}
            >
              <option value="active">{tc('status.active')}</option>
              <option value="inactive">{tc('status.inactive')}</option>
              <option value="all">{tc('labels.all')}</option>
            </Select>
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setStatus('active');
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
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(c) => c.id}
          loading={loading && !data}
          onRowClick={(c) => router.push(`/sales/customers/${c.id}`)}
          caption={t('customers.title')}
          empty={
            <EmptyState
              icon={Users}
              module="sales"
              title={filtered ? tc('table.emptyFiltered') : t('customers.emptyTitle')}
              description={filtered ? t('customers.emptyFilteredHint') : t('customers.emptyHint')}
              action={
                !filtered && canWrite ? (
                  <Button icon={Plus} onClick={() => setCreating(true)}>
                    {t('customers.new')}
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

      <CustomerFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(c) => {
          setCreating(false);
          toast.success(tc('toast.created'));
          router.push(`/sales/customers/${c.id}`);
        }}
      />
    </div>
  );
}
