'use client';

import { useId, useRef } from 'react';
import clsx from 'clsx';
import { useLocale } from '@/i18n/provider';

export interface TabItem {
  key: string;
  label: React.ReactNode;
  count?: number;
  disabled?: boolean;
}

/**
 * Controlled tabs. Render the panel yourself with `tabPanelProps(baseId, key)`
 * or simply pass `children` (the active panel).
 * Arrow keys follow the reading direction (swapped in RTL), Home / End.
 */
export function Tabs({
  items,
  value,
  onChange,
  label,
  children,
  className,
}: {
  items: TabItem[];
  value: string;
  onChange: (key: string) => void;
  /** aria-label of the tab list. */
  label?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const baseId = useId();
  const { dir } = useLocale();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const enabled = items.filter((i) => !i.disabled);

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = enabled.findIndex((i) => i.key === value);
    let next = -1;
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward) next = (idx + 1) % enabled.length;
    else if (e.key === backward) next = (idx - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = enabled.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const key = enabled[next].key;
    onChange(key);
    refs.current[key]?.focus();
  }

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200"
      >
        {items.map((item) => {
          const selected = item.key === value;
          return (
            <button
              key={item.key}
              ref={(el) => {
                refs.current[item.key] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.key}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.key}`}
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.key)}
              className={clsx(
                '-mb-px inline-flex h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap transition duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:opacity-50',
                selected
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800',
              )}
            >
              {item.label}
              {item.count != null && (
                <span className="ms-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600 tabular-nums">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {children != null && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-${value}`}
          aria-labelledby={`${baseId}-tab-${value}`}
          tabIndex={0}
          className="pt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {children}
        </div>
      )}
    </div>
  );
}
