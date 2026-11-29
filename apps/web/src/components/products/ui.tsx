'use client';

import { useCallback } from 'react';
import { StatusBadge } from '@/components/ui';
import { useT } from '@/i18n';
import { ApiRequestError } from '@/lib/api';
import { useApiText } from '@/lib/api-text';

/** Small building blocks shared by the product screens. */

/** Active / inactive badge (text from common.status). */
export function ActiveBadge({ active }: { active: boolean }) {
  return <StatusBadge status={active ? 'active' : 'inactive'} />;
}

/**
 * Turns an API error into a message in the current language. Validation (400)
 * details come from the server and stay as sent (they name the field or the line).
 */
export function useErrorText() {
  const tc = useT('common');
  const apiText = useApiText();
  const t = useT('products');
  return useCallback(
    (e: unknown): string => {
      if (e instanceof ApiRequestError) {
        if (e.status === 401) return tc('errors.unauthorized');
        if (e.status === 403) return tc('errors.forbidden');
        if (e.status === 404) return tc('errors.notFound');
        if (e.status === 409) return t('errors.duplicate');
        if (e.status === 413) return t('errors.tooLarge');
        if (e.status >= 500) return tc('errors.generic');
        return apiText(e, tc('errors.validation'));
      }
      if (e instanceof TypeError) return tc('errors.network');
      return tc('errors.generic');
    },
    [t, tc, apiText],
  );
}

/** Decimal written with a comma or a dot ("12,5" → "12.5"), trimmed. */
export function normaliseDecimal(value: string): string {
  return value.trim().replace(',', '.');
}

/** Margin colour: red below 0, amber below 10 %, green otherwise. */
export function marginClass(margin: string | null | undefined): string {
  if (margin == null) return 'text-slate-500';
  const n = Number(margin);
  if (n < 0) return 'text-red-700';
  if (n < 10) return 'text-amber-800';
  return 'text-emerald-700';
}
