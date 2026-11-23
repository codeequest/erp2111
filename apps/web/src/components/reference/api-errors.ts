import { ApiRequestError } from '@/lib/api';

/**
 * Turns an API error into a translated sentence. The API answers in English
 * ({ statusCode, message }); known cases are recognised by status (+ message
 * pattern) and mapped to a dictionary text, everything else falls back to the
 * generic texts of the `common` namespace.
 */
export interface ErrorRule {
  status: number | number[];
  /** Tested against the API message (case-insensitive patterns recommended). */
  match?: RegExp;
  message: string;
}

export interface CommonErrorTexts {
  network: string;
  forbidden: string;
  notFound: string;
  validation: string;
  generic: string;
}

export function apiErrorMessage(err: unknown, common: CommonErrorTexts, rules: ErrorRule[] = []): string {
  if (err instanceof ApiRequestError) {
    for (const rule of rules) {
      const statuses = Array.isArray(rule.status) ? rule.status : [rule.status];
      if (statuses.includes(err.status) && (!rule.match || rule.match.test(err.message))) {
        return rule.message;
      }
    }
    if (err.status === 403) return common.forbidden;
    if (err.status === 404) return common.notFound;
    if (err.status === 400 || err.status === 422) return common.validation;
    return common.generic;
  }
  // fetch() rejects with a TypeError when the server cannot be reached.
  if (err instanceof TypeError) return common.network;
  return common.generic;
}
