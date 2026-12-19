import { errorFields } from '@/lib/error-messages';

/** The field errors of a 400, keyed by the form's own path (`deposit.amount`, `reason`). */
export function fieldErrorsOf(
  error: unknown,
  allowed: RegExp,
): [string, string][] {
  return Object.entries(errorFields(error)).filter(([path]) =>
    allowed.test(path),
  );
}
