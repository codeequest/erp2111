'use client';

import { useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { Loader2, Search } from 'lucide-react';
import { salesField } from '@/components/sales/ui';

/**
 * A search box with a dropdown of results fetched as the user types.
 * Arrow keys + Enter pick a result; Escape closes the list.
 */
export function SearchSelect<T>({
  fetch,
  onPick,
  render,
  keyOf,
  placeholder,
  label,
  className,
  autoFocus,
  emptyText = 'No match',
}: {
  fetch: (q: string) => Promise<T[]>;
  onPick: (item: T) => void;
  render: (item: T, active: boolean) => React.ReactNode;
  keyOf: (item: T) => string;
  placeholder: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
  emptyText?: string;
}) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const seq = useRef(0);
  const fetchRef = useRef(fetch);
  fetchRef.current = fetch;

  useEffect(() => {
    if (!open) return;
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      fetchRef
        .current(q.trim())
        .then((r) => {
          if (n !== seq.current) return;
          setItems(r);
          setActive(0);
        })
        .catch(() => n === seq.current && setItems([]))
        .finally(() => n === seq.current && setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [q, open]);

  const pick = (item: T) => {
    onPick(item);
    setQ('');
    setOpen(false);
  };

  return (
    <div className={clsx('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && open && items[active]) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoFocus={autoFocus}
        className={clsx(salesField, 'w-full py-1.5 pr-8 pl-8')}
      />
      {loading && open && (
        <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-slate-400" />
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="animate-fade-up absolute z-30 mt-1 max-h-72 w-full min-w-[18rem] overflow-y-auto rounded-lg bg-white py-1 shadow-xl ring-1 ring-slate-900/10 [animation-duration:150ms]"
        >
          {items.length === 0 && !loading ? (
            <li className="px-3 py-2 text-sm text-slate-500">{emptyText}</li>
          ) : (
            items.map((it, i) => (
              <li
                key={keyOf(it)}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(it);
                }}
                onMouseEnter={() => setActive(i)}
                className={clsx(
                  'cursor-pointer px-3 py-2 text-sm transition-colors',
                  i === active ? 'bg-blue-50' : 'hover:bg-slate-50',
                )}
              >
                {render(it, i === active)}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
