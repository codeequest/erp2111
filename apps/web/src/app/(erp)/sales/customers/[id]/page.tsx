'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { FilePlus2, Pencil, Power, PowerOff } from 'lucide-react';
import type { CustomerDetail } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  PageHeader,
  Spinner,
  StatusBadge,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CustomerFormModal } from '@/components/sales/customer-form-modal';
import { OrdersList } from '@/components/sales/orders-list';
import { InfoRow, useSalesError } from '@/components/sales/shared';

export default function CustomerDetailPage() {
  const t = useT('sales');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useSalesError();
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can('sales.customer.write');

  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<CustomerDetail>(`/sales/customers/${id}`)
      .then(setCustomer)
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  async function setActive(isActive: boolean) {
    setBusy(true);
    try {
      setCustomer(await api<CustomerDetail>(`/sales/customers/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }));
      setToggling(false);
      toast.success(tc('toast.updated'));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const crumbs = [{ label: t('customers.title'), href: '/sales/customers' }];
  if (error) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader module="sales" breadcrumbs={crumbs} title={t('customers.title')} />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!customer) return <Spinner label={tc('labels.loading')} />;

  const over = customer.creditLimit != null && Number(customer.balance) > Number(customer.creditLimit);

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="sales"
        breadcrumbs={[...crumbs, { label: customer.name }]}
        title={customer.name}
        status={<StatusBadge status={customer.isActive ? 'active' : 'inactive'} />}
        subtitle={<span dir="ltr">{customer.code}</span>}
        actions={
          <>
            {canWrite && (
              <Button
                variant="secondary"
                icon={customer.isActive ? PowerOff : Power}
                onClick={() => (customer.isActive ? setToggling(true) : setActive(true))}
                loading={busy && !toggling}
              >
                {customer.isActive ? t('customers.deactivate') : t('customers.activate')}
              </Button>
            )}
            {canWrite && (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                {tc('actions.edit')}
              </Button>
            )}
            {customer.isActive && can('sales.order.write') && (
              <Button icon={FilePlus2} href={`/sales/quotations/new?customerId=${customer.id}`}>
                {t('customers.newQuotation')}
              </Button>
            )}
          </>
        }
      />

      {over && <Alert tone="warning">{t('customers.overLimit')}</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title={t('customers.identity')} />
            <CardBody>
              <dl className="grid gap-x-8 sm:grid-cols-2">
                <InfoRow label={t('customers.fields.code')}>
                  <span dir="ltr">{customer.code}</span>
                </InfoRow>
                <InfoRow label={t('customers.fields.taxId')}>
                  <span dir="ltr">{customer.taxId ?? '—'}</span>
                </InfoRow>
                <InfoRow label={t('customers.fields.email')}>
                  <span dir="ltr">{customer.email ?? '—'}</span>
                </InfoRow>
                <InfoRow label={t('customers.fields.phone')}>
                  <span dir="ltr">{customer.phone ?? '—'}</span>
                </InfoRow>
                <InfoRow label={t('customers.fields.paymentTermDays')}>
                  {t('customers.fields.days', { count: customer.paymentTermDays })}
                </InfoRow>
              </dl>
              {customer.address && (
                <p className="mt-3 text-sm whitespace-pre-line text-slate-700">
                  <span className="block text-slate-500">{t('customers.fields.address')}</span>
                  {customer.address}
                </p>
              )}
              {customer.notes && (
                <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{customer.notes}</p>
              )}
            </CardBody>
          </Card>

          {can('sales.order.read') && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">{t('customers.recentOrders')}</h2>
              <OrdersList customerId={customer.id} compact />
            </section>
          )}
        </div>

        <Card className="h-fit">
          <CardHeader title={t('customers.account')} />
          <CardBody>
            <dl className="divide-y divide-slate-100">
              <InfoRow label={t('customers.fields.balance')} strong>
                <span className={over ? 'text-red-700' : undefined}>{f.money(customer.balance)}</span>
              </InfoRow>
              <InfoRow label={t('customers.fields.creditLimit')}>
                {customer.creditLimit == null ? t('customers.fields.noLimit') : f.money(customer.creditLimit)}
              </InfoRow>
              {customer.availableCredit != null && (
                <InfoRow label={t('customers.fields.availableCredit')}>
                  <span className={Number(customer.availableCredit) < 0 ? 'text-red-700' : 'text-emerald-700'}>
                    {f.money(customer.availableCredit)}
                  </span>
                </InfoRow>
              )}
              <InfoRow label={t('customers.fields.openOrders')}>
                {customer.openOrders.count} · {f.money(customer.openOrders.total)}
              </InfoRow>
            </dl>
          </CardBody>
        </Card>
      </div>

      <CustomerFormModal
        open={editing}
        customer={customer}
        onClose={() => setEditing(false)}
        onSaved={(c) => {
          setCustomer(c);
          setEditing(false);
          toast.success(tc('toast.saved'));
        }}
      />
      <ConfirmDialog
        open={toggling}
        onClose={() => setToggling(false)}
        onConfirm={() => setActive(false)}
        loading={busy}
        danger
        title={t('customers.deactivateTitle', { name: customer.name })}
        message={t('customers.deactivateBody')}
        confirmLabel={t('customers.deactivate')}
      />
    </div>
  );
}
