'use client';

import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { useT } from '@/i18n/provider';
import { EmptyState } from './empty-state';
import { focusRing } from './utils';

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T, index: number) => React.ReactNode;
  sortable?: boolean;
  /** 'end' for numbers and amounts (adds tabular-nums). */
  align?: 'start' | 'end';
  /** CSS width, e.g. '8rem' or '20%'. */
  width?: string;
  /** Extra classes on th + td, e.g. 'hidden md:table-cell' for secondary columns. */
  className?: string;
}

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  loading?: boolean;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  /** Shown when rows is empty (an <EmptyState> or text). Defaults to a generic message. */
  empty?: React.ReactNode;
  /** Whole-row click; keep a real <Link> in the main cell for keyboard users. */
  onRowClick?: (row: T) => void;
  caption?: string;
  className?: string;
}

/**
 * Plain table with sortable headers, loading skeleton and empty state.
 * Place it in a <Card>; only the table scrolls horizontally, never the page.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  sort,
  onSortChange,
  empty,
  onRowClick,
  caption,
  className,
}: DataTableProps<T>) {
  const tc = useT('common');

  function toggle(key: string) {
    if (!onSortChange) return;
    onSortChange({ key, dir: sort?.key === key && sort.dir === 'asc' ? 'desc' : 'asc' });
  }

  return (
    <div className={clsx('overflow-x-auto', className)}>
      <table className="w-full text-sm" aria-busy={loading || undefined}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case">
            {columns.map((col) => {
              const active = sort?.key === col.key;
              const ariaSort = col.sortable
                ? active
                  ? sort!.dir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  style={col.width ? { width: col.width } : undefined}
                  className={clsx(
                    'sticky top-0 h-10 bg-slate-50 px-4 whitespace-nowrap',
                    col.align === 'end' ? 'text-end' : 'text-start',
                    col.className,
                  )}
                >
                  {col.sortable && onSortChange ? (
                    <button
                      type="button"
                      onClick={() => toggle(col.key)}
                      className={clsx(
                        'inline-flex items-center gap-1 rounded uppercase hover:text-slate-900 rtl:normal-case',
                        focusRing,
                      )}
                    >
                      {col.header}
                      {active ? (
                        sort!.dir === 'asc' ? (
                          <ArrowUp aria-hidden className="size-3.5 text-slate-900" />
                        ) : (
                          <ArrowDown aria-hidden className="size-3.5 text-slate-900" />
                        )
                      ) : (
                        <ChevronsUpDown aria-hidden className="size-3.5 text-slate-400" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 5 }, (_, i) => (
              <tr key={`sk${i}`} className="border-t border-slate-100">
                {columns.map((col) => (
                  <td key={col.key} className={clsx('h-12 px-4', col.className)}>
                    <div className="h-4 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
                  </td>
                ))}
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr className="border-t border-slate-100">
              <td colSpan={columns.length}>
                {empty ?? <EmptyState title={tc('table.empty')} />}
              </td>
            </tr>
          ) : (
            rows.map((row, i) => (
              <tr
                key={rowKey(row, i)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={clsx(
                  'border-t border-slate-100 hover:bg-slate-50',
                  onRowClick && 'cursor-pointer',
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={clsx(
                      'h-12 px-4 text-slate-700',
                      col.align === 'end' ? 'text-end tabular-nums' : 'text-start',
                      col.className,
                    )}
                  >
                    {col.cell(row, i)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {loading && <span className="sr-only">{tc('table.loading')}</span>}
    </div>
  );
}
