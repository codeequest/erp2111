'use client';

import { useCallback, useEffect, useState } from 'react';
import { History } from 'lucide-react';
import type { SettingsCompany, TaxRateRow } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useT } from '@/i18n/provider';
import { Alert, Button, PageHeader, Skeleton, Tabs } from '@/components/ui';
import { CompanyTab } from '@/components/settings/company-tab';
import { PdfTab } from '@/components/settings/pdf-tab';
import { SequencesTab } from '@/components/settings/sequences-tab';
import { AccessDenied, useErrorText } from '@/components/settings/shared';
import { TaxRatesTab } from '@/components/settings/tax-rates-tab';

const TABS = ['company', 'taxRates', 'numbering', 'pdf'] as const;
type TabKey = (typeof TABS)[number];

export default function SettingsPage() {
  const { can } = useAuth();
  const t = useT('settings');
  const errorText = useErrorText();
  const allowed = can('admin.settings.manage');
  const [tab, setTab] = useState<TabKey>('company');
  const [company, setCompany] = useState<SettingsCompany | null>(null);
  const [taxRates, setTaxRates] = useState<TaxRateRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  // The active tab is kept in the URL (?tab=numbering) so it survives a reload.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q && (TABS as readonly string[]).includes(q)) setTab(q as TabKey);
  }, []);

  function changeTab(key: string) {
    setTab(key as TabKey);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState(null, '', url);
  }

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      api<SettingsCompany>('/settings/company'),
      api<TaxRateRow[]>('/settings/tax-rates'),
    ])
      .then(([c, r]) => {
        setCompany(c);
        setTaxRates(r);
      })
      .catch((e) => setError(errorText(e, t('common:errors.loadFailed'))));
  }, [errorText, t]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) return <AccessDenied permission="admin.settings.manage" page={t('page.title')} />;

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6">
      <PageHeader
        module="admin"
        title={t('page.title')}
        subtitle={t('page.subtitle')}
        breadcrumbs={[{ label: t('page.title') }]}
        actions={
          can('admin.audit.read') ? (
            <Button href="/admin/audit" variant="secondary" icon={History}>
              {t('page.auditLink')}
            </Button>
          ) : undefined
        }
      />

      {error && (
        <Alert
          tone="error"
          action={
            <Button size="sm" variant="secondary" onClick={load}>
              {t('common:actions.retry')}
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      <Tabs
        label={t('page.tabsLabel')}
        value={tab}
        onChange={changeTab}
        items={TABS.map((key) => ({
          key,
          label: t(`tabs.${key}`),
          count: key === 'taxRates' && company ? taxRates.length : undefined,
        }))}
      >
        {tab === 'numbering' ? (
          <SequencesTab />
        ) : tab === 'pdf' ? (
          <PdfTab />
        ) : !company ? (
          error ? null : (
            <div className="grid gap-6 lg:grid-cols-3" aria-busy="true">
              <Skeleton className="h-64 lg:col-span-2" />
              <Skeleton className="h-64" />
            </div>
          )
        ) : tab === 'company' ? (
          <CompanyTab company={company} taxRates={taxRates} onChange={setCompany} />
        ) : (
          <TaxRatesTab
            company={company}
            taxRates={taxRates}
            onRatesChange={setTaxRates}
            onCompanyChange={setCompany}
          />
        )}
      </Tabs>
    </div>
  );
}
