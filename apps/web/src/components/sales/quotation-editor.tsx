'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import {
  AlertTriangle,
  FileText,
  Loader2,
  Package,
  Plus,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  CustomerPage,
  CustomerRow,
  SalesFormOptions,
  SalesOrderDetail,
  SalesOrderInput,
  SalesProductOption,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AccessDenied } from '@/components/page-header';
import { ErrorBanner, Field } from '@/components/admin/ui';
import { SearchSelect } from '@/components/sales/search-select';
import {
  CreditMeter,
  SalesPageHeader,
  card,
  money,
  qty,
  salesBtnPrimary,
  salesBtnSecondary,
  salesField,
  salesInput,
  todayIso,
} from '@/components/sales/ui';

type Line = {
  key: number;
  option: SalesProductOption;
  unitId: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
};

const QTY = /^(?!0+(\.0+)?$)\d{1,12}(\.\d{1,4})?$/;
const PRICE = /^\d{1,12}(\.\d{1,4})?$/;
const PCT = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
/** Same rounding as the API (half-up to cents); for the live preview only. */
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

function amounts(l: Line) {
  const q = Number(l.quantity) || 0;
  const gross = r2(q * (Number(l.unitPrice) || 0));
  const discount = r2((gross * (Number(l.discountPct) || 0)) / 100);
  const net = r2(gross - discount);
  const tax = r2((net * (Number(l.taxRate) || 0)) / 100);
  const factor = Number(l.option.units.find((u) => u.unitId === l.unitId)?.factor ?? 1);
  const cost =
    l.option.averageCost !== undefined ? r2(q * factor * Number(l.option.averageCost)) : null;
  return { gross, discount, net, tax, total: r2(net + tax), base: q * factor, cost };
}

let nextKey = 1;

/** Create a quotation (orderId undefined) or edit one. */
export function QuotationEditor({
  orderId,
  initialCustomerId,
}: {
  orderId?: string;
  initialCustomerId?: string;
}) {
  const router = useRouter();
  const { can } = useAuth();
  const seeCost = can('inventory.cost.view');

  const [opts, setOpts] = useState<SalesFormOptions | null>(null);
  const [customer, setCustomer] = useState<CustomerRow | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIso());
  const [validUntil, setValidUntil] = useState(todayIso(30));
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [number, setNumber] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const fetchOption = useCallback(async (sku: string, productId: string, wh: string) => {
    const r = await api<SalesProductOption[]>(
      `/sales/orders/product-options?warehouseId=${wh}&search=${encodeURIComponent(sku)}`,
    );
    return r.find((o) => o.id === productId) ?? null;
  }, []);

  // Load the form options, then the quotation being edited (or the preset customer).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const o = await api<SalesFormOptions>('/sales/orders/form-options');
        if (cancelled) return;
        setOpts(o);
        if (orderId) {
          const order = await api<SalesOrderDetail>(`/sales/orders/${orderId}`);
          if (order.status !== 'QUOTATION') {
            router.replace(`/sales/orders/${orderId}`);
            return;
          }
          const cust = await api<CustomerPage>(
            `/sales/customers?status=all&search=${encodeURIComponent(order.customer.code)}`,
          );
          const options = await Promise.all(
            order.lines.map((l) => fetchOption(l.product.sku, l.product.id, order.warehouse.id)),
          );
          if (cancelled) return;
          setNumber(order.number);
          setCustomer(cust.items.find((c) => c.id === order.customer.id) ?? null);
          setWarehouseId(order.warehouse.id);
          setOrderDate(order.orderDate);
          setValidUntil(order.validUntil ?? '');
          setNotes(order.notes ?? '');
          setLines(
            order.lines.flatMap((l, i) =>
              options[i]
                ? [
                    {
                      key: nextKey++,
                      option: options[i]!,
                      unitId: l.unit.id,
                      quantity: String(Number(l.quantity)),
                      unitPrice: String(Number(l.unitPrice)),
                      discountPct: String(Number(l.discountPct)),
                      taxRate: String(Number(l.taxRate)),
                    },
                  ]
                : [],
            ),
          );
        } else {
          setWarehouseId(o.warehouses[0]?.id ?? '');
          if (initialCustomerId) {
            const found = await api<CustomerRow>(`/sales/customers/${initialCustomerId}`);
            if (!cancelled && found.isActive) setCustomer(found);
          }
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, initialCustomerId, fetchOption, router]);

  // Stock figures depend on the warehouse: refresh them when it changes.
  const changeWarehouse = async (wh: string) => {
    setWarehouseId(wh);
    const fresh = await Promise.all(lines.map((l) => fetchOption(l.option.sku, l.option.id, wh)));
    setLines((ls) => ls.map((l, i) => (fresh[i] ? { ...l, option: fresh[i]! } : l)));
  };

  const addProduct = (p: SalesProductOption) => {
    const base = p.units.find((u) => u.isBase) ?? p.units[0];
    setLines((ls) => [
      ...ls,
      {
        key: nextKey++,
        option: p,
        unitId: base.unitId,
        quantity: '1',
        unitPrice: String(Number(base.price)),
        discountPct: '0',
        taxRate: String(Number(p.taxRate)),
      },
    ]);
  };

  const patch = (key: number, p: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const computed = useMemo(() => lines.map((l) => ({ line: l, a: amounts(l) })), [lines]);
  const totals = computed.reduce(
    (t, { a }) => ({
      subtotal: t.subtotal + a.gross,
      discount: t.discount + a.discount,
      tax: t.tax + a.tax,
      net: t.net + a.net,
      cost: t.cost + (a.cost ?? 0),
    }),
    { subtotal: 0, discount: 0, tax: 0, net: 0, cost: 0 },
  );
  const total = r2(totals.subtotal - totals.discount + totals.tax);

  // Base units asked per product across all lines vs what the warehouse can give.
  const requiredByProduct = new Map<string, number>();
  computed.forEach(({ line, a }) =>
    requiredByProduct.set(line.option.id, (requiredByProduct.get(line.option.id) ?? 0) + a.base),
  );

  const lineErrors = (l: Line) => ({
    quantity: !QTY.test(l.quantity),
    unitPrice: !PRICE.test(l.unitPrice),
    discountPct: !PCT.test(l.discountPct),
    taxRate: !PCT.test(l.taxRate),
  });
  const invalid =
    !customer ||
    !warehouseId ||
    !lines.length ||
    (validUntil !== '' && validUntil < orderDate) ||
    lines.some((l) => Object.values(lineErrors(l)).some(Boolean));

  async function save() {
    setTouched(true);
    if (invalid || !customer) return;
    setBusy(true);
    setError(null);
    const body: SalesOrderInput = {
      customerId: customer.id,
      warehouseId,
      orderDate,
      validUntil: validUntil || null,
      notes: notes.trim() || null,
      lines: lines.map((l) => ({
        productId: l.option.id,
        unitId: l.unitId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPct: l.discountPct,
        taxRate: l.taxRate,
      })),
    };
    try {
      const saved = await api<SalesOrderDetail>(
        orderId ? `/sales/orders/${orderId}` : '/sales/orders',
        {
          method: orderId ? 'PATCH' : 'POST',
          body: JSON.stringify(body),
        },
      );
      router.push(`/sales/orders/${saved.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!can('sales.order.write')) {
    return <AccessDenied permission="sales.order.write" what="the quotation editor" />;
  }
  if (loading || !opts) {
    return error ? (
      <div className="mx-auto max-w-3xl">
        <ErrorBanner message={error} />
      </div>
    ) : (
      <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" />
    );
  }
  const cur = opts.currency;
  const marginTotal = totals.net - totals.cost;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-24">
      <SalesPageHeader
        icon={FileText}
        title={orderId ? `Edit ${number}` : 'New quotation'}
        description={orderId ? 'Changes replace the lines of this quotation' : 'Prices exclude tax'}
        trail={[
          { label: 'Quotations', href: '/sales/quotations' },
          ...(orderId && number ? [{ label: number, href: `/sales/orders/${orderId}` }] : []),
          { label: orderId ? 'Edit' : 'New' },
        ]}
      />

      {/* Header */}
      <div
        className={clsx(
          card,
          'animate-fade-up grid gap-4 p-5 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]',
        )}
      >
        <div>
          <span className="mb-1 block text-sm font-medium text-slate-700">Customer *</span>
          {customer ? (
            <div className="flex items-start gap-3 rounded-lg bg-gradient-to-br from-blue-50 to-white p-3 ring-1 ring-blue-100">
              <div className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-blue-600 text-white">
                <UserRound className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-slate-900">{customer.name}</p>
                <p className="font-mono text-xs text-slate-500">{customer.code}</p>
                <div className="mt-1.5">
                  <CreditMeter
                    limit={customer.creditLimit}
                    used={Number(customer.balance) + Number(customer.openOrders) + total}
                    currency={cur}
                  />
                </div>
              </div>
              <button
                onClick={() => setCustomer(null)}
                className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                aria-label="Change customer"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <>
              <SearchSelect<CustomerRow>
                label="Customer"
                placeholder="Search a customer…"
                fetch={(q) =>
                  api<CustomerPage>(
                    `/sales/customers?pageSize=10${q ? `&search=${encodeURIComponent(q)}` : ''}`,
                  ).then((r) => r.items)
                }
                keyOf={(c) => c.id}
                onPick={setCustomer}
                render={(c) => (
                  <div className="flex justify-between gap-3">
                    <span className="truncate">{c.name}</span>
                    <span className="font-mono text-xs text-slate-400">{c.code}</span>
                  </div>
                )}
                emptyText="No active customer matches"
              />
              {touched && !customer && (
                <p className="animate-fade-up mt-1 text-xs text-red-600">Choose a customer</p>
              )}
            </>
          )}
        </div>
        <Field label="Ship from *">
          <select
            value={warehouseId}
            onChange={(e) => void changeWarehouse(e.target.value)}
            className={salesInput}
          >
            {opts.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input
            type="date"
            value={orderDate}
            onChange={(e) => setOrderDate(e.target.value)}
            className={salesInput}
          />
        </Field>
        <Field
          label="Valid until"
          error={validUntil && validUntil < orderDate ? 'Before the quotation date' : null}
        >
          <input
            type="date"
            value={validUntil}
            min={orderDate}
            onChange={(e) => setValidUntil(e.target.value)}
            className={salesInput}
          />
        </Field>
      </div>

      {/* Lines */}
      <div className={clsx(card, 'animate-fade-up overflow-visible [animation-delay:60ms]')}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          <h2 className="font-semibold text-slate-900">Lines</h2>
          <SearchSelect<SalesProductOption>
            className="min-w-[16rem] flex-1 sm:max-w-md"
            label="Add a product"
            placeholder="Add a product: SKU, barcode or name…"
            fetch={(q) =>
              api<SalesProductOption[]>(
                `/sales/orders/product-options?warehouseId=${warehouseId}${q ? `&search=${encodeURIComponent(q)}` : ''}`,
              )
            }
            keyOf={(p) => p.id}
            onPick={addProduct}
            render={(p) => (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-slate-800">{p.name}</p>
                  <p className="font-mono text-xs text-slate-400">{p.sku}</p>
                </div>
                <div className="text-right text-xs whitespace-nowrap">
                  <p className="font-medium text-slate-700">
                    {money(p.units.find((u) => u.isBase)?.price, cur)}
                  </p>
                  <p
                    className={clsx(Number(p.available) > 0 ? 'text-emerald-600' : 'text-red-500')}
                  >
                    {qty(p.available)} {p.units.find((u) => u.isBase)?.code} available
                  </p>
                </div>
              </div>
            )}
            emptyText="No active product matches"
          />
        </div>

        {lines.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <div className="grid size-12 place-items-center rounded-2xl bg-gradient-to-br from-sky-50 to-blue-100">
              <Package className="size-5 text-blue-500" />
            </div>
            <p className="mt-3 font-medium text-slate-800">No lines yet</p>
            <p className="text-sm text-slate-500">Search a product above to add the first line.</p>
            {touched && (
              <p className="animate-shake mt-2 text-xs text-red-600">Add at least one line</p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2.5 pl-5">Product</th>
                  <th className="px-2 py-2.5">Qty</th>
                  <th className="px-2 py-2.5">Unit</th>
                  <th className="px-2 py-2.5 text-right">Unit price</th>
                  <th className="px-2 py-2.5 text-right">Disc. %</th>
                  <th className="px-2 py-2.5 text-right">Tax %</th>
                  <th className="px-2 py-2.5 text-right">Net</th>
                  {seeCost && <th className="px-2 py-2.5 text-right">Margin</th>}
                  <th className="w-10 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {computed.map(({ line: l, a }) => {
                  const err = touched ? lineErrors(l) : null;
                  const need = requiredByProduct.get(l.option.id) ?? 0;
                  const short = need > Number(l.option.available);
                  const margin = a.cost !== null ? r2(a.net - a.cost) : null;
                  const mPct = margin !== null && a.net ? (margin / a.net) * 100 : null;
                  const baseCode = l.option.units.find((u) => u.isBase)?.code;
                  return (
                    <tr key={l.key} className="animate-fade-up align-top">
                      <td className="px-3 py-2 pl-5">
                        <p className="max-w-64 truncate font-medium text-slate-800">
                          {l.option.name}
                        </p>
                        <p className="font-mono text-xs text-slate-400">{l.option.sku}</p>
                        <p
                          className={clsx(
                            'mt-0.5 flex items-center gap-1 text-[11px]',
                            short ? 'font-medium text-amber-700' : 'text-slate-400',
                          )}
                        >
                          {short && <AlertTriangle className="size-3" />}
                          {qty(l.option.available)} {baseCode} available
                          {short && ` · ${qty(need)} needed`}
                        </p>
                      </td>
                      <td className="px-2 py-2">
                        <NumInput
                          value={l.quantity}
                          onChange={(v) => patch(l.key, { quantity: v })}
                          invalid={err?.quantity}
                          label="Quantity"
                          className="w-20"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={l.unitId}
                          onChange={(e) => {
                            const u = l.option.units.find((x) => x.unitId === e.target.value)!;
                            patch(l.key, { unitId: u.unitId, unitPrice: String(Number(u.price)) });
                          }}
                          className={clsx(salesField, 'py-1.5')}
                          aria-label="Unit"
                        >
                          {l.option.units.map((u) => (
                            <option key={u.unitId} value={u.unitId}>
                              {u.code}
                              {!u.isBase && ` (${qty(u.factor)})`}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <NumInput
                          value={l.unitPrice}
                          onChange={(v) => patch(l.key, { unitPrice: v })}
                          invalid={err?.unitPrice}
                          label="Unit price"
                          className="w-28"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <NumInput
                          value={l.discountPct}
                          onChange={(v) => patch(l.key, { discountPct: v })}
                          invalid={err?.discountPct}
                          label="Discount %"
                          className="w-16"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={l.taxRate}
                          onChange={(e) => patch(l.key, { taxRate: e.target.value })}
                          className={clsx(salesField, 'py-1.5')}
                          aria-label="Tax rate"
                        >
                          {[
                            ...new Set([
                              l.taxRate,
                              ...opts.taxRates.map((t) => String(Number(t.rate))),
                            ]),
                          ]
                            .sort((x, y) => Number(x) - Number(y))
                            .map((r) => (
                              <option key={r} value={r}>
                                {r}%
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="px-2 py-2 pt-3.5 text-right font-medium whitespace-nowrap text-slate-900 tabular-nums">
                        {money(a.net)}
                        {a.discount > 0 && (
                          <p className="text-[11px] font-normal text-slate-400 line-through">
                            {money(a.gross)}
                          </p>
                        )}
                      </td>
                      {seeCost && (
                        <td className="px-2 py-2 pt-3.5 text-right whitespace-nowrap tabular-nums">
                          <MarginCell margin={margin} pct={mPct} />
                        </td>
                      )}
                      <td className="px-2 py-2">
                        <button
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          className="rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                          aria-label={`Remove ${l.option.sku}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className={clsx(card, 'animate-fade-up p-5 [animation-delay:100ms]')}>
          <Field label="Notes" hint="Printed on the PDF">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              maxLength={2000}
              className={clsx(salesInput, 'resize-y')}
              placeholder="Delivery terms, payment conditions…"
            />
          </Field>
        </div>
        <TotalsCard
          currency={cur}
          subtotal={totals.subtotal}
          discount={totals.discount}
          tax={totals.tax}
          total={total}
          margin={
            seeCost && lines.length
              ? {
                  value: r2(marginTotal),
                  pct: totals.net ? (marginTotal / totals.net) * 100 : null,
                }
              : null
          }
        />
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Sticky action bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/80 backdrop-blur-md lg:left-64">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <span className="text-sm text-slate-500">
            {lines.length} line{lines.length === 1 ? '' : 's'} ·{' '}
            <b className="text-slate-900 tabular-nums">{money(total, cur)}</b>
          </span>
          <div className="flex gap-2">
            <button onClick={() => router.back()} className={salesBtnSecondary}>
              Cancel
            </button>
            <button
              onClick={save}
              disabled={busy || (touched && invalid)}
              className={salesBtnPrimary}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {orderId ? 'Save quotation' : 'Create quotation'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NumInput({
  value,
  onChange,
  invalid,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  label: string;
  className?: string;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(',', '.'))}
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid}
      className={clsx(
        salesField,
        'py-1.5 text-right tabular-nums',
        invalid && 'animate-shake border-red-400 focus:border-red-500 focus:ring-red-500/20',
        className,
      )}
    />
  );
}

export function MarginCell({ margin, pct }: { margin: number | null; pct: number | null }) {
  if (margin === null) return <span className="text-slate-300">—</span>;
  const tone =
    margin < 0 ? 'text-red-600' : pct !== null && pct < 10 ? 'text-amber-600' : 'text-emerald-700';
  return (
    <span className={clsx('font-medium', tone)}>
      {money(margin)}
      {pct !== null && (
        <span className="block text-[11px] font-normal opacity-80">{pct.toFixed(1)}%</span>
      )}
    </span>
  );
}

export function TotalsCard({
  currency,
  subtotal,
  discount,
  tax,
  total,
  margin,
}: {
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  margin: { value: number; pct: number | null } | null;
}) {
  return (
    <div className={clsx(card, 'animate-fade-up overflow-hidden [animation-delay:140ms]')}>
      <dl className="space-y-2 p-5 text-sm">
        <div className="flex justify-between text-slate-600">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{money(subtotal, currency)}</dd>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-slate-600">
            <dt>Discount</dt>
            <dd className="text-red-600 tabular-nums">−{money(discount, currency)}</dd>
          </div>
        )}
        <div className="flex justify-between text-slate-600">
          <dt>Tax</dt>
          <dd className="tabular-nums">{money(tax, currency)}</dd>
        </div>
      </dl>
      <div className="flex items-baseline justify-between bg-gradient-to-r from-blue-600 to-sky-500 px-5 py-4 text-white">
        <span className="text-sm font-medium opacity-90">Total</span>
        <span key={total} className="animate-fade-up text-2xl font-semibold tabular-nums">
          {money(total, currency)}
        </span>
      </div>
      {margin && (
        <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
          <span className="text-slate-500">Margin (at average cost)</span>
          <MarginCell margin={margin.value} pct={margin.pct} />
        </div>
      )}
    </div>
  );
}
