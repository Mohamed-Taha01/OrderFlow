import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * The one error body every API answer uses (research.md R11,
 * contracts/http-api.md): a stable `code` the screens translate, an English
 * `message` for people reading logs, and `fields` for form errors.
 */
export interface ApiErrorBody {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export class ApiError extends HttpException {
  constructor(
    status: HttpStatus,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    const body: ApiErrorBody = fields ? { code, message, fields } : { code, message };
    super(body, status);
  }
}

interface StandardIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>;
}

function issuePath(issue: StandardIssue): string {
  return (issue.path ?? [])
    .map((part) => String(typeof part === 'object' ? part.key : part))
    .join('.');
}

/**
 * The `exceptionFactory` of the global StandardSchemaValidationPipe: input
 * that fails a shared schema becomes 400 `invalid_input` with the first
 * message per field. Shared schemas use codes as messages
 * (`password_too_short`), so the screens can translate them.
 */
export function validationError(issues: readonly StandardIssue[]): ApiError {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const path = issuePath(issue) || '_';
    fields[path] ??= issue.message;
  }
  return new ApiError(
    HttpStatus.BAD_REQUEST,
    'invalid_input',
    'The request does not match the expected input.',
    fields,
  );
}

/** Whether `error` is a Prisma unique violation (P2002) on the named constraint. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; meta?: unknown };
  if (candidate.code !== 'P2002') return false;
  // With the pg driver adapter the constraint name sits in the adapter's
  // error details; without it, in `meta.target`. Search both.
  return JSON.stringify(candidate.meta ?? {}).includes(constraint);
}

/**
 * The database error under a Prisma error, as the pg driver adapter reports
 * it: `meta.driverAdapterError.cause` (P2010 for raw queries, P2039 and
 * others for model calls).
 */
function driverCause(error: unknown): { originalCode?: unknown; originalMessage?: unknown } | null {
  if (typeof error !== 'object' || error === null) return null;
  const meta = (error as { meta?: { driverAdapterError?: { cause?: unknown } } }).meta;
  const cause = meta?.driverAdapterError?.cause;
  return typeof cause === 'object' && cause !== null ? cause : null;
}

/**
 * Whether `error` is a CHECK violation (SQLSTATE 23514) on the named
 * constraint, raised by the table or by a trigger it fired, such as
 * `inventory_physical_gte_reserved_check` under a stock movement.
 */
export function isCheckViolation(error: unknown, constraint: string): boolean {
  const cause = driverCause(error);
  if (!cause || cause.originalCode !== '23514') return false;
  const message = typeof cause.originalMessage === 'string' ? cause.originalMessage : '';
  return message.includes(`"${constraint}"`);
}

/**
 * Whether `error` is a unique violation (SQLSTATE 23505) on the named
 * constraint or index, raised inside a raw query or a database function,
 * where Prisma reports it as P2010 rather than P2002.
 */
export function isDatabaseUniqueViolation(error: unknown, constraint: string): boolean {
  const cause = driverCause(error);
  if (!cause || cause.originalCode !== '23505') return false;
  const message = typeof cause.originalMessage === 'string' ? cause.originalMessage : '';
  return message.includes(`"${constraint}"`);
}

/** Whether `error` is a foreign key refusal (P2003, SQLSTATE 23503): a RESTRICT link still points here. */
export function isForeignKeyViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  if ((error as { code?: unknown }).code === 'P2003') return true;
  return driverCause(error)?.originalCode === '23503';
}

/**
 * Turns a unique violation on one of `map`'s constraints into 409 with the
 * matching field marked `taken` (FR-011). Returns null for anything else,
 * so the caller rethrows it.
 */
export function uniqueViolationToFields(
  error: unknown,
  map: Readonly<Record<string, string>>,
): ApiError | null {
  for (const [constraint, field] of Object.entries(map)) {
    if (isUniqueViolation(error, constraint)) {
      return new ApiError(
        HttpStatus.CONFLICT,
        `${field}_taken`,
        `This ${field} is already taken.`,
        { [field]: 'taken' },
      );
    }
  }
  return null;
}
