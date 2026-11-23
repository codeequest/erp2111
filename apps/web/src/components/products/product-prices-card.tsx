'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Tags } from 'lucide-react';
import type { ProductListPrices } from '@erp/shared';
import { Alert, Card, CardBody, CardHeader, Spinner } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';
import { useErrorText } from './ui';

/** The product's price in every active price list. `version` reloads it after a save. */
export function ProductPricesCard({ productId, version }: { productId: string; version: string }) {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const errorText = useErrorText();
  const [data, setData] = useState<ProductListPrices[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ProductListPrices[]>(`/inventory/products/${productId}/prices`)
      .then(setData)
      .catch((e) => setError(errorText(e)));
  }, [productId, version, errorText]);

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Tags aria-hidden className="size-4 text-slate-400" /> {t('priceLists.title')}
          </span>
        }
        actions={
          <Link
            href="/inventory/products/price-lists"
            className="rounded text-xs font-medium text-mod-inventory-strong hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t('prices.manage')}
          </Link>
        }
      />
      <CardBody>
        {error ? (
          <Alert tone="error">{error}</Alert>
        ) : !data ? (
          <Spinner label={tc('labels.loading')} />
        ) : data.length === 0 ? (
          <p className="text-sm text-slate-500">{t('prices.none')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-500">
                <tr>
                  <th scope="col" className="pb-2 text-start font-medium">
                    {t('prices.list')}
                  </th>
                  {data[0].lines.map((l) => (
                    <th key={l.unit.id} scope="col" className="pb-2 text-end font-medium">
                      {l.unit.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((p) => (
                  <tr key={p.priceList.id}>
                    <td className="py-2 text-slate-700">{p.priceList.name}</td>
                    {p.lines.map((l) => (
                      <td key={l.unit.id} className="py-2 text-end tabular-nums">
                        <span className={l.fixed ? 'font-semibold text-slate-900' : 'text-slate-600'}>
                          {f.money(l.price)}
                        </span>
                        {l.fixed && (
                          <span
                            className="relative ms-1 text-[10px] text-mod-inventory-strong"
                            title={t('prices.ownPrice')}
                          >
                            ●<span className="sr-only"> {t('prices.ownPrice')}</span>
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.some((p) => p.lines.some((l) => l.fixed)) && (
          <p className="mt-2 text-xs text-slate-500">
            <span className="text-mod-inventory-strong">●</span> {t('prices.legend')}
          </p>
        )}
      </CardBody>
    </Card>
  );
}
