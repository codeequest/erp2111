'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ClipboardList, Pencil, Plus, Power, PowerOff, Wallet } from 'lucide-react';
import type { SupplierDetail } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  KpiCard,
  PageHeader,
  Spinner,
  useToast,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { SupplierFormModal } from '@/components/purchasing/supplier-form-modal';
import { PoTable } from '@/components/purchasing/po-table';
import { ActiveBadge, usePurchasingError } from '@/components/purchasing/ui';

export default function SupplierDetailPage() {
  const t = useT('purchasing');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = usePurchasingError();
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const canWrite = can('purchasing.supplier.write');
  const canOrder = can('purchasing.order.write');
  const canSeeOrders = can('purchasing.order.read');

  const [supplier, setSupplier] = useState<SupplierDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const load = useCallback(() => {
    api<SupplierDetail>(`/purchasing/suppliers/${id}`)
      .then((s) => {
        setSupplier(s);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, [id, errorText]);

  useEffect(load, [load]);

  async function setActive(active: boolean) {
    if (!supplier) return;
    setToggling(true);
    try {
      const s = await api<SupplierDetail>(
        `/purchasing/suppliers/${supplier.id}/${active ? 'activate' : 'deactivate'}`,
        { method: 'POST' },
      );
      setSupplier(s);
      toast.success(active ? t('suppliers.activated') : t('suppliers.deactivated'));
      setConfirmOff(false);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setToggling(false);
    }
  }

  if (error && !supplier) {
    return (
      <div className="mx-auto max-w-screen-2xl space-y-6">
        <PageHeader
          module="purchasing"
          breadcrumbs={[{ label: t('suppliers.title'), href: '/purchasing/suppliers' }]}
          title={t('suppliers.title')}
        />
        <Alert tone="error">{error}</Alert>
      </div>
    );
  }
  if (!supplier) return <Spinner label={tc('labels.loading')} />;

  const info: [string, React.ReactNode][] = [
    [t('suppliers.fields.code'), <span dir="ltr" className="font-mono">{supplier.code}</span>],
    [t('suppliers.fields.email'), supplier.email ? <span dir="ltr">{supplier.email}</span> : '—'],
    [t('suppliers.fields.phone'), supplier.phone ? <span dir="ltr">{supplier.phone}</span> : '—'],
    [t('suppliers.fields.taxId'), supplier.taxId ? <span dir="ltr">{supplier.taxId}</span> : '—'],
    [t('suppliers.paymentTerms'), t('days', { count: supplier.paymentTermDays })],
    [t('suppliers.fields.address'), supplier.address ?? '—'],
    [t('suppliers.fields.notes'), supplier.notes ?? '—'],
  ];

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[
          { label: t('suppliers.title'), href: '/purchasing/suppliers' },
          { label: supplier.name },
        ]}
        title={supplier.name}
        subtitle={<span dir="ltr">{supplier.code}</span>}
        status={<ActiveBadge active={supplier.isActive} />}
        actions={
          <>
            {canWrite && (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                {tc('actions.edit')}
              </Button>
            )}
            {canWrite &&
              (supplier.isActive ? (
                <Button variant="secondary" icon={PowerOff} onClick={() => setConfirmOff(true)}>
                  {t('suppliers.deactivate')}
                </Button>
              ) : (
                <Button variant="secondary" icon={Power} loading={toggling} onClick={() => setActive(true)}>
                  {t('suppliers.activate')}
                </Button>
              ))}
            {canOrder && supplier.isActive && (
              <Button icon={Plus} href={`/purchasing/orders/new?supplierId=${supplier.id}`}>
                {t('suppliers.newOrder')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          module="purchasing"
          label={t('suppliers.balanceDue')}
          value={f.money(supplier.balanceDue)}
          icon={Wallet}
          hint={`${t('suppliers.openBills', { count: supplier.openBillCount })} · ${t('suppliers.balanceHint')}`}
          alert={Number(supplier.balanceDue) > 0}
        />
        <KpiCard
          module="purchasing"
          label={t('suppliers.orderCount')}
          value={f.number(supplier.orderCount)}
          icon={ClipboardList}
          href={canSeeOrders ? `/purchasing/orders?supplierId=${supplier.id}` : undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader title={t('suppliers.recentOrders')} />
          <PoTable
            rows={supplier.recentOrders}
            showSupplier={false}
            caption={t('suppliers.recentOrders')}
            empty={<EmptyState icon={ClipboardList} module="purchasing" title={t('suppliers.noOrders')} />}
          />
        </Card>
        <Card>
          <CardHeader title={t('suppliers.contact')} />
          <CardBody>
            <dl className="space-y-3 text-sm">
              {info.map(([label, value]) => (
                <div key={label} className="grid grid-cols-3 gap-2">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="col-span-2 break-words whitespace-pre-line text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </div>

      <SupplierFormModal
        open={editing}
        onClose={() => setEditing(false)}
        supplier={supplier}
        onSaved={(s) => {
          setSupplier(s);
          setEditing(false);
        }}
      />
      <ConfirmDialog
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        onConfirm={() => setActive(false)}
        title={t('suppliers.deactivateTitle', { name: supplier.name })}
        message={t('suppliers.deactivateBody')}
        confirmLabel={t('suppliers.deactivate')}
        danger
        loading={toggling}
      />
    </div>
  );
}
