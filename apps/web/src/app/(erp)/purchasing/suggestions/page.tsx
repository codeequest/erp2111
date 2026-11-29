'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PackagePlus, RefreshCw } from 'lucide-react';
import type {
  PoLookups,
  PoSuggestionCreateResult,
  PoSuggestionGroup,
  PoSuggestionLine,
  PoSuggestions,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  DataTable,
  EmptyState,
  Field,
  PageHeader,
  Select,
  Spinner,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { linkClass, usePurchasingError } from '@/components/purchasing/ui';

const groupKey = (g: PoSuggestionGroup) => g.supplier?.id ?? 'none';

export default function SuggestedOrdersPage() {
  const t = useT('purchasing');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = usePurchasingError();
  const { can } = useAuth();
  const canWrite = can('purchasing.order.write');

  const [data, setData] = useState<PoSuggestions | null>(null);
  const [lookups, setLookups] = useState<PoLookups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** Unticked products (everything is selected by default). */
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [noSupplierChoice, setNoSupplierChoice] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const [created, setCreated] = useState<PoSuggestionCreateResult['orders']>([]);

  const load = useCallback(() => {
    setLoading(true);
    api<PoSuggestions>('/purchasing/orders/suggestions')
      .then((d) => {
        setData(d);
        setError(null);
        setExcluded(new Set());
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  }, [errorText]);

  useEffect(load, [load]);
  useEffect(() => {
    api<PoLookups>('/purchasing/orders/lookups')
      .then(setLookups)
      .catch(() => setLookups(null));
  }, []);

  function toggle(id: string) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function createGroup(g: PoSuggestionGroup) {
    const supplierId = g.supplier?.id ?? noSupplierChoice;
    const productIds = g.lines.map((l) => l.product.id).filter((id) => !excluded.has(id));
    if (!supplierId || productIds.length === 0) return;
    setCreating(groupKey(g));
    try {
      const res = await api<PoSuggestionCreateResult>('/purchasing/orders/suggestions', {
        method: 'POST',
        body: JSON.stringify({ groups: [{ supplierId, productIds }] }),
      });
      setCreated((c) => [...res.orders, ...c]);
      toast.success(t('suggestions.created', { count: res.orders.length }));
      load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setCreating(null);
    }
  }

  const columns = (g: PoSuggestionGroup): DataTableColumn<PoSuggestionLine>[] => {
    const allOn = g.lines.every((l) => !excluded.has(l.product.id));
    return [
      {
        key: 'select',
        width: '3rem',
        header: (
          <input
            type="checkbox"
            aria-label={t('suggestions.selectAll')}
            checked={allOn}
            onChange={(e) =>
              setExcluded((prev) => {
                const next = new Set(prev);
                g.lines.forEach((l) => (e.target.checked ? next.delete(l.product.id) : next.add(l.product.id)));
                return next;
              })
            }
            className="size-4 accent-primary"
          />
        ),
        cell: (l) => (
          <input
            type="checkbox"
            aria-label={t('suggestions.selectLine', { name: l.product.name })}
            checked={!excluded.has(l.product.id)}
            onChange={() => toggle(l.product.id)}
            className="size-4 accent-primary"
          />
        ),
      },
      {
        key: 'product',
        header: t('suggestions.columns.product'),
        cell: (l) => (
          <div>
            <div className="font-medium text-slate-900">{l.product.name}</div>
            <div dir="ltr" className="text-start font-mono text-xs text-slate-500">
              {l.product.sku}
            </div>
          </div>
        ),
      },
      {
        key: 'stock',
        header: t('suggestions.columns.stock'),
        align: 'end',
        cell: (l) => <span className="text-amber-800">{f.qty(l.stockOnHand)}</span>,
      },
      {
        key: 'onOrder',
        header: t('suggestions.columns.onOrder'),
        align: 'end',
        className: 'hidden md:table-cell',
        cell: (l) => f.qty(l.onOrder),
      },
      {
        key: 'min',
        header: t('suggestions.columns.min'),
        align: 'end',
        className: 'hidden md:table-cell',
        cell: (l) => f.qty(l.minStock),
      },
      {
        key: 'qty',
        header: t('suggestions.columns.qty'),
        align: 'end',
        cell: (l) => (
          <span className="font-semibold text-slate-900">
            {f.qty(l.suggestedQty)} <span dir="ltr" className="text-xs font-normal text-slate-500">{l.unit.code}</span>
          </span>
        ),
      },
      {
        key: 'price',
        header: t('suggestions.columns.price'),
        align: 'end',
        className: 'hidden lg:table-cell',
        cell: (l) => f.money(l.unitPrice),
      },
      {
        key: 'subtotal',
        header: t('suggestions.columns.subtotal'),
        align: 'end',
        cell: (l) => f.money(l.lineSubtotal),
      },
      {
        key: 'source',
        header: t('suggestions.columns.source'),
        className: 'hidden xl:table-cell',
        cell: (l) => <span className="text-slate-600">{t(`suggestions.source.${l.source}`)}</span>,
      },
    ];
  };

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="purchasing"
        breadcrumbs={[{ label: t('suggestions.title') }]}
        title={t('suggestions.title')}
        subtitle={t('suggestions.subtitle')}
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={load} loading={loading && !!data}>
            {t('suggestions.refresh')}
          </Button>
        }
      />

      {error && <Alert tone="error">{error}</Alert>}

      {created.length > 0 && (
        <Alert tone="success" title={t('suggestions.created', { count: created.length })}>
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {created.map((o) => (
              <li key={o.id}>
                <Link href={`/purchasing/orders/${o.id}`} className={linkClass}>
                  <span dir="ltr">{o.number}</span>
                </Link>{' '}
                · {o.supplier.name} · {f.money(o.total)}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {!data && loading && <Spinner label={tc('labels.loading')} />}

      {data && data.groups.length === 0 && (
        <Card>
          <EmptyState
            icon={PackagePlus}
            module="purchasing"
            title={t('suggestions.emptyTitle')}
            description={t('suggestions.emptyBody')}
          />
        </Card>
      )}

      {data?.groups.map((g) => {
        const key = groupKey(g);
        const selected = g.lines.filter((l) => !excluded.has(l.product.id));
        const selectedSubtotal = selected.reduce((s, l) => s + Number(l.lineSubtotal), 0);
        const supplierReady = g.supplier ? true : Boolean(noSupplierChoice);
        return (
          <Card key={key} className="overflow-hidden">
            <CardHeader
              title={
                g.supplier ? (
                  <span>
                    {g.supplier.name}{' '}
                    <span dir="ltr" className="font-mono text-xs font-normal text-slate-500">
                      {g.supplier.code}
                    </span>
                  </span>
                ) : (
                  t('suggestions.noSupplier')
                )
              }
              description={t('suggestions.products', { count: g.lines.length })}
            />
            {!g.supplier && (
              <CardBody className="space-y-3 border-b border-slate-100">
                <Alert tone="warning">{t('suggestions.noSupplierHint')}</Alert>
                {canWrite && (
                  <Field label={t('suggestions.supplierFor')} className="max-w-sm">
                    <Select value={noSupplierChoice} onChange={(e) => setNoSupplierChoice(e.target.value)}>
                      <option value="">{t('orders.chooseSupplier')}</option>
                      {lookups?.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </CardBody>
            )}
            <DataTable
              caption={g.supplier?.name ?? t('suggestions.noSupplier')}
              columns={columns(g)}
              rows={g.lines}
              rowKey={(l) => l.product.id}
            />
            <CardFooter>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-slate-700 tabular-nums">
                  {t('suggestions.estimated', { amount: f.money(selectedSubtotal) })}
                </span>
                {canWrite && (
                  <Button
                    icon={PackagePlus}
                    loading={creating === key}
                    disabled={!supplierReady || selected.length === 0 || (creating !== null && creating !== key)}
                    onClick={() => createGroup(g)}
                  >
                    {t('suggestions.create')}
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
