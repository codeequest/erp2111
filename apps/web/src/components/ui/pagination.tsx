'use client';

import { useId } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useFormat, useT } from '@/i18n/provider';
import { Button } from './button';

export interface PaginationProps {
  /** 1-based current page. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizes?: number[];
  className?: string;
}

/** "1–25 of 340", page size selector, previous / next. Put it at the bottom of the table Card. */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizes = [25, 50, 100],
  className,
}: PaginationProps) {
  const tc = useT('common');
  const f = useFormat();
  const sizeId = useId();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label={tc('pagination.label')}
      className={clsx(
        'flex flex-col gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <p className="tabular-nums" aria-live="polite">
        {total === 0
          ? tc('pagination.empty')
          : tc('pagination.range', { from: f.number(from), to: f.number(to), total: f.number(total) })}
      </p>
      <div className="flex items-center gap-3">
        {onPageSizeChange && (
          <label htmlFor={sizeId} className="flex items-center gap-2">
            <span className="hidden sm:inline">{tc('pagination.perPage')}</span>
            <select
              id={sizeId}
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={tc('pagination.perPage')}
              className="h-11 rounded-lg border border-slate-300 bg-white px-2 text-sm tabular-nums pointer-fine:h-9 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {pageSizes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="tabular-nums">{tc('pagination.page', { page, pages })}</span>
        <div className="flex gap-1">
          <Button
            variant="secondary"
            size="icon"
            icon={ChevronLeft}
            iconClassName="rtl:rotate-180"
            aria-label={tc('pagination.previous')}
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          />
          <Button
            variant="secondary"
            size="icon"
            icon={ChevronRight}
            iconClassName="rtl:rotate-180"
            aria-label={tc('pagination.next')}
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
          />
        </div>
      </div>
    </nav>
  );
}
