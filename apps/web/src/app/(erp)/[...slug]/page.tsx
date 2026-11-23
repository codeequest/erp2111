'use client';

/**
 * SKELETON PAGE — catches every menu URL that has no real page yet
 * (e.g. /sales/orders). To build a screen, create its own route file,
 * e.g. src/app/(erp)/sales/orders/page.tsx; Next.js then uses it instead of this one.
 */
import { notFound, usePathname } from 'next/navigation';
import { Construction, Download, Lock, Plus, Search, Upload } from 'lucide-react';
import { findNavItem } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import { ITEM_ICONS } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, type BreadcrumbItem } from '@/components/ui/page-header';

const API_DOCS_URL = process.env.NEXT_PUBLIC_API_DOCS_URL ?? 'http://localhost:4000/api/docs';

export default function ModulePlaceholderPage() {
  const pathname = usePathname();
  const { can } = useAuth();
  const tc = useT('common');
  const tn = useT('nav');
  const match = findNavItem(pathname);
  if (!match) notFound();

  const { module, item } = match;
  const isSubPage = pathname !== item.href;
  const itemLabel = tn.raw(`items.${item.key}.label`, undefined, item.label);
  const moduleLabel = tn.raw(`modules.${module.key}.label`, undefined, module.label);
  const permission = (
    <code dir="ltr" className="rounded bg-slate-100 px-1 text-xs">
      {item.permission}
    </code>
  );

  if (!can(item.permission)) {
    return (
      <Card className="mx-auto mt-16 max-w-md">
        <EmptyState
          icon={Lock}
          title={<span className="text-lg">{tc('access.deniedTitle')}</span>}
          description={tc('access.deniedBody', { permission: item.permission, page: itemLabel })}
          action={
            <Button href="/dashboard" variant="secondary">
              {tc('access.backToDashboard')}
            </Button>
          }
        />
      </Card>
    );
  }

  const breadcrumbs: BreadcrumbItem[] = [
    { label: itemLabel, href: isSubPage ? item.href : undefined },
    ...(isSubPage ? [{ label: pathname.slice(item.href.length + 1), ltr: true }] : []),
  ];
  const notBuilt = tc('placeholder.notBuilt');

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module={module.key}
        title={itemLabel}
        subtitle={tn.raw(`items.${item.key}.description`, undefined, item.description)}
        breadcrumbs={breadcrumbs}
        actions={
          <>
            <Button variant="secondary" icon={Upload} disabled title={notBuilt}>
              {tc('actions.import')}
            </Button>
            <Button variant="secondary" icon={Download} disabled title={notBuilt}>
              {tc('actions.export')}
            </Button>
            <Button icon={Plus} disabled title={notBuilt}>
              {tc('actions.new')}
            </Button>
          </>
        }
      />

      <Card>
        <div className="flex items-center gap-3 border-b border-slate-200 p-4">
          <div className="relative w-full md:max-w-xs">
            <Search
              aria-hidden
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              disabled
              aria-label={tc('actions.search')}
              placeholder={tc('placeholder.search', { name: itemLabel.toLocaleLowerCase() })}
              className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50 ps-9 pe-3 text-sm placeholder:text-slate-500 pointer-fine:h-10"
            />
          </div>
        </div>
        <EmptyState
          icon={ITEM_ICONS[item.key] ?? Construction}
          module={module.key}
          title={tc('placeholder.title')}
          description={
            <>
              {tc('placeholder.body', { module: moduleLabel, permission: '\u0000' })
                .split('\u0000')
                .flatMap((part, i) => (i === 0 ? [part] : [permission, part]))
                .map((node, i) => (
                  <span key={i}>{node}</span>
                ))}
            </>
          }
          action={
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="rounded text-sm font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {tc('placeholder.apiDocs')}
            </a>
          }
        />
      </Card>
    </div>
  );
}
