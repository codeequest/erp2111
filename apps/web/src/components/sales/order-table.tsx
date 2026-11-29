'use client';

import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import type { SalesOrderListItem } from '@erp/shared';
import { OrderStatusBadge, day, money } from '@/components/sales/ui';

export function OrderTable({
  items,
  currency,
  showCustomer = true,
  dimmed,
}: {
  items: SalesOrderListItem[];
  currency: string;
  showCustomer?: boolean;
  dimmed?: boolean;
}) {
  const router = useRouter();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
          <tr>
            <th className="px-4 py-2.5">Number</th>
            <th className="px-4 py-2.5">Date</th>
            {showCustomer && <th className="px-4 py-2.5">Customer</th>}
            <th className="hidden px-4 py-2.5 md:table-cell">Valid until</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-4 py-2.5 text-right">Total</th>
            <th className="hidden px-4 py-2.5 xl:table-cell">By</th>
          </tr>
        </thead>
        <tbody className={clsx('divide-y divide-slate-100', dimmed && 'opacity-60')}>
          {items.map((o, i) => {
            const expired =
              o.status === 'QUOTATION' && o.validUntil !== null && o.validUntil < todayIso();
            return (
              <tr
                key={o.id}
                onClick={() => router.push(`/sales/orders/${o.id}`)}
                style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}
                className="animate-fade-up group cursor-pointer transition-colors hover:bg-blue-50/40"
              >
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <div className="font-mono text-xs font-semibold text-slate-900 group-hover:text-blue-700">
                    {o.number}
                  </div>
                  {o.quotationNo && (
                    <div className="font-mono text-[11px] text-slate-400">{o.quotationNo}</div>
                  )}
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{day(o.orderDate)}</td>
                {showCustomer && (
                  <td className="max-w-56 px-4 py-2.5">
                    <div className="truncate text-slate-800">{o.customer.name}</div>
                    <div className="font-mono text-[11px] text-slate-400">{o.customer.code}</div>
                  </td>
                )}
                <td
                  className={clsx(
                    'hidden px-4 py-2.5 whitespace-nowrap md:table-cell',
                    expired ? 'font-medium text-red-600' : 'text-slate-500',
                  )}
                >
                  {o.status === 'QUOTATION' ? day(o.validUntil) : '—'}
                  {expired && <span className="ml-1 text-xs">(expired)</span>}
                </td>
                <td className="px-4 py-2.5">
                  <OrderStatusBadge status={o.status} />
                </td>
                <td className="px-4 py-2.5 text-right font-medium whitespace-nowrap text-slate-900 tabular-nums">
                  {money(o.total, currency)}
                </td>
                <td className="hidden px-4 py-2.5 whitespace-nowrap text-slate-500 xl:table-cell">
                  {o.createdBy.fullName}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function todayIso() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
