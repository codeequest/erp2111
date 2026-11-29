'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { Search } from 'lucide-react';
import type { RefWarehouse, StockLevelPage, StockLevelRow, StockMoveTypeCode } from '@erp/shared';
import { Input, StatusBadge, type BadgeTone } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { ApiRequestError, api } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

/**
 * Building blocks shared by the stock screens (levels, ledger, adjustments, transfers, opening).
 *   useStockErrorText()  API error -> message in the current language (422 = not enough stock + detail)
 *   useWarehouses()      active warehouses, default first
 *   MoveTypeBadge        translated badge of a StockMove type
 *   ProductPicker        search-as-you-type product finder (uses GET stock/levels, so it needs
 *                        inventory.stock.read only and shows the quantity in `warehouseId`)
 */

export function useStockErrorText() {
  const tc = useT('common');
  const apiText = useApiText();
  const t = useT('stock');
  return useCallback(
    (e: unknown): string => {
      if (e instanceof ApiRequestError) {
        if (e.status === 401) return tc('errors.unauthorized');
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 404) return tc('errors.notFound');
        if (e.status === 422) return `${t('errors.insufficient')} — ${e.message}`;
        if (e.status === 413) return tc('errors.validation');
        if (e.status >= 500) return tc('errors.generic');
        return apiText(e, tc('errors.validation'));
      }
      if (e instanceof TypeError) return tc('errors.network');
      return tc('errors.generic');
    },
    [t, tc, apiText],
  );
}

export function useWarehouses() {
  const [warehouses, setWarehouses] = useState<RefWarehouse[] | null>(null);
  useEffect(() => {
    api<RefWarehouse[]>('/inventory/warehouses')
      .then((list) => setWarehouses(list.filter((w) => w.isActive)))
      .catch(() => setWarehouses([]));
  }, []);
  return warehouses;
}

const TYPE_TONES: Record<StockMoveTypeCode, BadgeTone> = {
  OPENING: 'neutral',
  RECEIPT: 'success',
  DELIVERY: 'info',
  ADJUSTMENT: 'warning',
  TRANSFER_IN: 'validated',
  TRANSFER_OUT: 'validated',
  CUSTOMER_RETURN: 'success',
};

export function MoveTypeBadge({ type }: { type: StockMoveTypeCode }) {
  const t = useT('stock');
  return <StatusBadge status={type} tone={TYPE_TONES[type]} label={t(`types.${type}`)} />;
}

/** "12,5" -> "12.5", trimmed. */
export function normaliseQty(value: string): string {
  return value.trim().replace(',', '.');
}

export const QTY_RE = /^-?\d{1,14}([.,]\d{1,4})?$/;

export interface PickedProduct {
  productId: string;
  sku: string;
  name: string;
  unitCode: string;
  /** Quantity in the picker's warehouse ("0" when none) */
  quantity: string;
}

/**
 * Combobox: type at least 2 characters, pick with the mouse or the keyboard (arrows + Enter).
 * `exclude` greys out products already in the form.
 */
export function ProductPicker({
  warehouseId,
  exclude,
  onPick,
  disabled,
  label,
}: {
  warehouseId?: string;
  exclude?: Set<string>;
  onPick: (p: PickedProduct) => void;
  disabled?: boolean;
  label?: string;
}) {
  const t = useT('stock');
  const f = useFormat();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PickedProduct[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      const params = new URLSearchParams({ search: q, includeZero: 'true', pageSize: '20' });
      if (warehouseId) params.set('warehouseId', warehouseId);
      setLoading(true);
      api<StockLevelPage>(`/inventory/stock/levels?${params}`)
        .then((res) => {
          if (cancelled) return;
          const seen = new Map<string, PickedProduct>();
          res.items.forEach((r: StockLevelRow) => {
            if (!seen.has(r.productId)) {
              seen.set(r.productId, {
                productId: r.productId,
                sku: r.sku,
                name: r.name,
                unitCode: r.unitCode,
                quantity: warehouseId ? r.quantity : '0',
              });
            }
          });
          setItems([...seen.values()].slice(0, 10));
          setActive(0);
          setOpen(true);
        })
        .catch(() => !cancelled && setItems([]))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, warehouseId]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function pick(p: PickedProduct) {
    if (exclude?.has(p.productId)) return;
    onPick(p);
    setQuery('');
    setItems([]);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (open && items[active]) {
        e.preventDefault();
        pick(items[active]);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const showList = open && query.trim().length >= 2;

  return (
    <div ref={box} className="relative">
      <Search
        aria-hidden
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
      />
      <Input
        type="search"
        role="combobox"
        aria-label={label ?? t('lines.searchLabel')}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && items[active] ? `${listId}-${active}` : undefined}
        value={query}
        disabled={disabled}
        placeholder={t('lines.searchPlaceholder')}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => items.length && setOpen(true)}
        onKeyDown={onKey}
        className="ps-9"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {loading && !items.length && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('common:labels.loading')}</li>
          )}
          {!loading && !items.length && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('lines.noMatch')}</li>
          )}
          {items.map((p, i) => {
            const taken = exclude?.has(p.productId);
            return (
              <li
                key={p.productId}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={taken || undefined}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseEnter={() => setActive(i)}
                className={clsx(
                  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                  i === active && 'bg-slate-100',
                  taken && 'cursor-not-allowed opacity-50',
                )}
              >
                <span dir="ltr" className="w-24 shrink-0 truncate font-mono text-xs text-slate-500">
                  {p.sku}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-900">{p.name}</span>
                {taken ? (
                  <span className="text-xs text-slate-500">{t('lines.already')}</span>
                ) : (
                  warehouseId && (
                    <span className="text-xs tabular-nums text-slate-500">
                      {f.qty(p.quantity)} <span dir="ltr">{p.unitCode}</span>
                    </span>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
