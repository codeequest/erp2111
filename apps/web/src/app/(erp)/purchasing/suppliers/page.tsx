'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, Plus, Search } from 'lucide-react';
import type { Paginated, SupplierListItem, SupplierStatusFilter } from '@erp/shared';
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
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { SupplierFormModal } from '@/components/purchasing/supplier-form-modal';
import { ActiveBadge, linkClass, usePurchasingError } from '@/components/purchasing/ui';

export default function SuppliersPage() {
  const t = useT('purchasing');
  const tc = useT('common');
  const errorText = usePurchasingError();
  const router = useRouter();
  const { can } = useAuth();
  const canWrite = can('purchasing.supplier.write');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<SupplierStatusFilter>('active');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<Paginated<SupplierListItem> | null>(null);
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
    api<Paginated<SupplierListItem>>(`/purchasing/suppliers?${params}`)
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

  const columns: DataTableColumn<SupplierListItem>[] = [
    {
      key: 'code',
      header: t('suppliers.fields.code'),
      cell: (s) => (
        <span dir="ltr" className="font-mono text-xs text-slate-600">
          {s.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: t('suppliers.fields.name'),
      cell: (s) => (
        <Link href={`/purchasing/suppliers/${s.id}`} onClick={(e) => e.stopPropagation()} className={linkClass}>
          {s.name}
        </Link>
      ),
    },
    {
      key: 'email',
      header: t('suppliers.fields.email'),
      className: 'hidden md:table-cell',
      cell: (s) => (s.email ? <span dir="ltr">{s.email}</span> : '—'),
    },
    {
      key: 'phone',
      header: t('suppliers.fields.phone'),
      className: 'hidden lg:table-cell',
      cell: (s) => (s.phone ? <span dir="ltr">{s.phone}</span> : '—'),
    },
    {
      key: 'terms',
      header: t('suppliers.paymentTerms'),
      align: 'end',
      className: 'hidden sm:table-cell',
      cell: (s) => <span className="tabular-nums">{t('days', { count: s.paymentTermDays })}</span>,
    },
    {
      key: 'status',
      header: tc('labels.status'),
      cell: (s) => <ActiveBadge active={s.isActive} />,
    },
  ];

  const filtered = Boolean(search || status !== 'active');

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[{ label: t('suppliers.title') }]}
        title={t('suppliers.title')}
        subtitle={data ? t('suppliers.count', { count: data.total }) : t('suppliers.subtitle')}
        actions={
          canWrite && (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              {t('suppliers.new')}
            </Button>
          )
        }
      />

      <Card>
        <div className="flex flex-col gap-3 p-4 md:flex-row md:items-end">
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
                placeholder={t('suppliers.searchPlaceholder')}
                className="ps-9"
              />
            </div>
          </Field>
          <Field label={tc('labels.status')} className="w-full md:w-44">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as SupplierStatusFilter);
                setPage(1);
              }}
            >
              <option value="active">{t('statusFilter.active')}</option>
              <option value="inactive">{t('statusFilter.inactive')}</option>
              <option value="all">{t('statusFilter.all')}</option>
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
          caption={t('suppliers.title')}
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(s) => s.id}
          loading={loading && !data}
          onRowClick={(s) => router.push(`/purchasing/suppliers/${s.id}`)}
          empty={
            filtered ? (
              <EmptyState icon={Building2} module="purchasing" title={tc('table.emptyFiltered')} />
            ) : (
              <EmptyState
                icon={Building2}
                module="purchasing"
                title={t('suppliers.emptyTitle')}
                description={t('suppliers.emptyBody')}
                action={
                  canWrite && (
                    <Button icon={Plus} onClick={() => setCreating(true)}>
                      {t('suppliers.new')}
                    </Button>
                  )
                }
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

      <SupplierFormModal
        open={creating}
        onClose={() => setCreating(false)}
        supplier={null}
        onSaved={(s) => {
          setCreating(false);
          router.push(`/purchasing/suppliers/${s.id}`);
        }}
      />
    </div>
  );
}
