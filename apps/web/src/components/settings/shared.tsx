'use client';

import { useCallback } from 'react';
import { Lock } from 'lucide-react';
import { ApiRequestError } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { Button, Card, EmptyState } from '@/components/ui';
import { useApiText } from '@/lib/api-text';

/**
 * Turns an API / network error into a translated sentence. Server messages are in
 * English, so they are only appended as a detail for 400 / 409.
 */
export function useErrorText() {
  const tc = useT('common');
  const apiText = useApiText();
  return useCallback(
    (e: unknown, fallback: string = tc('errors.generic')): string => {
      if (e instanceof ApiRequestError) {
        if (e.status === 401) return tc('errors.unauthorized');
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 404) return tc('errors.notFound');
        if (e.status === 400 || e.status === 409) return apiText(e, fallback);
        return fallback;
      }
      if (e instanceof TypeError) return tc('errors.network');
      return fallback;
    },
    [tc, apiText],
  );
}

/** Shown instead of the page when the user lacks the permission. */
export function AccessDenied({ permission, page }: { permission: string; page: string }) {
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
