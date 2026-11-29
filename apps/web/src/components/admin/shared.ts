'use client';

import { useCallback } from 'react';
import { ADMIN_ERROR_CODES, type AdminErrorCode, type PermissionCode } from '@erp/shared';
import { ApiRequestError } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { useApiText } from '@/lib/api-text';

/** i18n key of a permission description: admin:permissions.<code with dashes>. */
export function permissionKey(code: PermissionCode): string {
  return `permissions.${code.replaceAll('.', '-')}`;
}

/** Business error code sent by the admin endpoints, if any. */
export function adminErrorCode(error: unknown): AdminErrorCode | null {
  if (!(error instanceof ApiRequestError)) return null;
  const code = (error.body as { code?: string } | undefined)?.code;
  return code && (ADMIN_ERROR_CODES as readonly string[]).includes(code)
    ? (code as AdminErrorCode)
    : null;
}

/** Turns an API error into a translated message (known codes), else the API text. */
export function useAdminErrorMessage() {
  const t = useT('admin');
  const apiText = useApiText();
  return useCallback(
    (error: unknown): string => {
      const code = adminErrorCode(error);
      if (code) return t.raw(`errors.${code}`);
      if (error instanceof ApiRequestError && error.status < 500 && error.message) {
        return apiText(error, t('errors.generic'));
      }
      return t('errors.generic');
    },
    [t, apiText],
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
