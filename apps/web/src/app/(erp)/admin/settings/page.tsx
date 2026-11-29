'use client';

import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Building2, Hash, Percent, Settings } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { AccessDenied } from '@/components/page-header';
import { AdminPageHeader } from '@/components/admin/ui';
import { CompanySettings } from '@/components/admin/company-settings';
import { TaxRateSettings } from '@/components/admin/tax-rate-settings';
import { NumberingSettings } from '@/components/admin/numbering-settings';

const TABS = [
  { key: 'company', label: 'Company', icon: Building2 },
  { key: 'taxes', label: 'Tax rates', icon: Percent },
  { key: 'numbering', label: 'Document numbering', icon: Hash },
] as const;
type Tab = (typeof TABS)[number]['key'];

/** The tab lives in the URL hash (#taxes) so it survives a reload and can be linked to. */
function tabFromHash(): Tab {
  const h = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  return TABS.some((t) => t.key === h) ? (h as Tab) : 'company';
}

export default function SettingsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState<Tab>('company');

  useEffect(() => {
    const sync = () => setTab(tabFromHash());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  if (!can('admin.settings.manage')) {
    return <AccessDenied permission="admin.settings.manage" what="Settings" />;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <AdminPageHeader
        icon={Settings}
        crumb="Settings"
        title="Settings"
        description="Company details, tax rates and document numbering"
      />

      <div
        role="tablist"
        className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/60 p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => {
              history.replaceState(null, '', `#${t.key}`);
              setTab(t.key);
            }}
            className={clsx(
              'inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium whitespace-nowrap transition',
              tab === t.key
                ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5'
                : 'text-slate-600 hover:bg-white/60 hover:text-slate-900',
            )}
          >
            <t.icon className={clsx('size-4', tab === t.key && 'text-mod-admin')} />
            {t.label}
          </button>
        ))}
      </div>

      <div key={tab} role="tabpanel" className="animate-fade-up">
        {tab === 'company' && <CompanySettings />}
        {tab === 'taxes' && <TaxRateSettings />}
        {tab === 'numbering' && <NumberingSettings />}
      </div>
    </div>
  );
}
