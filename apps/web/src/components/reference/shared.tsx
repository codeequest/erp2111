'use client';

import { Lock } from 'lucide-react';
import type { PermissionCode } from '@erp/shared';
import { useT } from '@/i18n/provider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { apiErrorMessage, type ErrorRule } from './api-errors';

/** Shown instead of the page when the user lacks the read permission. */
export function AccessDenied({ permission, page }: { permission: PermissionCode; page: string }) {
  const tc = useT('common');
  return (
    <Card className="mx-auto mt-16 max-w-md">
      <EmptyState
        icon={Lock}
        title={<span className="text-lg">{tc('access.deniedTitle')}</span>}
        description={tc('access.deniedBody', { permission, page })}
        action={
          <Button href="/dashboard" variant="secondary">
            {tc('access.backToDashboard')}
          </Button>
        }
      />
    </Card>
  );
}

/** Translates API errors with the module rules, falling back to common texts. */
export function useErrorMessage() {
  const tc = useT('common');
  return (err: unknown, rules: ErrorRule[] = []) =>
    apiErrorMessage(
      err,
      {
        network: tc('errors.network'),
        forbidden: tc('errors.forbidden'),
        notFound: tc('errors.notFound'),
        validation: tc('errors.validation'),
        generic: tc('errors.generic'),
      },
      rules,
    );
}

/** Error block for a failed list load, with a retry button. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const tc = useT('common');
  return (
    <Alert
      tone="error"
      title={tc('errors.loadFailed')}
      action={
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {tc('actions.retry')}
        </Button>
      }
    >
      {message}
    </Alert>
  );
}

/** Skeleton rows while a list is loading. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  const tc = useT('common');
  return (
    <div className="space-y-3 p-4" aria-busy="true" aria-label={tc('table.loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}
