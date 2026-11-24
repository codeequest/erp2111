'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import clsx from 'clsx';
import type { PoProductOption } from '@erp/shared';
import { Input } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api } from '@/lib/api';

/**
 * Search box that lists active products (name, SKU, barcode) and calls onPick.
 * Keyboard: arrows move, Enter picks, Escape closes.
 */
export function ProductPicker({ onPick }: { onPick: (p: PoProductOption) => void }) {
  const t = useT('purchasing');
  const f = useFormat();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<PoProductOption[]>([]);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const id = setTimeout(() => {
      setLoading(true);
      const q = query.trim();
      api<PoProductOption[]>(`/purchasing/orders/products${q ? `?search=${encodeURIComponent(q)}` : ''}`)
        .then((r) => {
          if (cancelled) return;
          setItems(r);
          setActive(0);
        })
        .catch(() => !cancelled && setItems([]))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, open]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  function pick(p: PoProductOption) {
    onPick(p);
    setQuery('');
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

  return (
    <div ref={boxRef} className="relative w-full md:max-w-md">
      <Search
        aria-hidden
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
      />
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        aria-label={t('orders.lines.add')}
        placeholder={t('orders.lines.searchProduct')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        className="ps-9"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
          {loading && items.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('orders.lines.searching')}</li>
          )}
          {!loading && items.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-500">{t('orders.lines.noProduct')}</li>
          )}
          {items.map((p, i) => {
            const low = Number(p.minStock) > 0 && Number(p.stockOnHand) < Number(p.minStock);
            return (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                onMouseEnter={() => setActive(i)}
                className={clsx(
                  'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                  i === active ? 'bg-slate-100' : 'hover:bg-slate-50',
                )}
              >
                <Plus aria-hidden className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">{p.name}</span>
                  <span dir="ltr" className="block text-start font-mono text-xs text-slate-500">
                    {p.sku}
                  </span>
                </span>
                <span className={clsx('text-xs tabular-nums', low ? 'text-amber-800' : 'text-slate-500')}>
                  {t('orders.lines.stock', { qty: f.qty(p.stockOnHand), min: f.qty(p.minStock) })}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
