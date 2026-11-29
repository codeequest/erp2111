'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import type { ErpModuleKey } from '@erp/shared';
import { useT } from '@/i18n/provider';
import { MODULE_COLORS } from '@/components/icons';

export interface BreadcrumbItem {
  label: React.ReactNode;
  href?: string;
  /** Keep codes / document numbers left-to-right in Arabic. */
  ltr?: boolean;
}

/**
 * Trail: Home › <module> › items… The module crumb (if `module` is given) is
 * coloured; the last item is the current page.
 */
export function Breadcrumbs({
  items,
  module,
  className,
}: {
  items: BreadcrumbItem[];
  module?: ErpModuleKey;
  className?: string;
}) {
  const tc = useT('common');
  const tn = useT('nav');
  const trail: (BreadcrumbItem & { module?: boolean })[] = [
    { label: tc('breadcrumb.home'), href: '/dashboard' },
    ...(module && module !== 'dashboard'
      ? [{ label: tn.raw(`modules.${module}.label`), module: true }]
      : []),
    ...items,
  ];
  return (
    <nav aria-label={tc('breadcrumb.label')} className={className}>
      <ol className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
        {trail.map((crumb, i) => {
          const last = i === trail.length - 1;
          return (
            <li key={i} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight aria-hidden className="size-3 shrink-0 rtl:rotate-180" />}
              {last ? (
                <span
                  aria-current="page"
                  dir={crumb.ltr ? 'ltr' : undefined}
                  className="max-w-64 truncate text-slate-700"
                >
                  {crumb.label}
                </span>
              ) : crumb.href ? (
                <Link
                  href={crumb.href}
                  dir={crumb.ltr ? 'ltr' : undefined}
                  className="rounded hover:text-slate-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span
                  className={clsx(crumb.module && module && MODULE_COLORS[module].strong, 'font-medium')}
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface PageHeaderProps {
  module?: ErpModuleKey;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  /** Buttons; put the single primary action last. */
  actions?: React.ReactNode;
  /** Usually a <StatusBadge> next to the title (document pages). */
  status?: React.ReactNode;
  /** Render the title left-to-right (document numbers). */
  titleLtr?: boolean;
  className?: string;
}

export function PageHeader({
  module,
  title,
  subtitle,
  breadcrumbs,
  actions,
  status,
  titleLtr,
  className,
}: PageHeaderProps) {
  // Browser tab title = the page title (text of the <h1>), e.g. "INV-2026-00008 · ERP".
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const text = h1.current?.textContent?.trim();
    if (text) document.title = `${text} · ERP`;
  });
  return (
    <header className={className}>
      {breadcrumbs && <Breadcrumbs items={breadcrumbs} module={module} />}
      <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {module && <div aria-hidden className={clsx('mb-2 h-1 w-10 rounded-full', MODULE_COLORS[module].bg)} />}
          <div className="flex flex-wrap items-center gap-3">
            <h1 ref={h1} dir={titleLtr ? 'ltr' : undefined} className="text-2xl font-semibold text-slate-900">
              {title}
            </h1>
            {status}
          </div>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        </div>
        {actions && (
          <div className="flex w-full flex-wrap gap-2 *:flex-1 sm:w-auto sm:*:flex-none">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
