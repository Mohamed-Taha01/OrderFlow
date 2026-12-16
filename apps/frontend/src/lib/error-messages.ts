import { ApiError } from '@/lib/api'
import type { Locale } from '@/stores/ui-store'

/**
 * Text for the codes the shared schemas and the API return (research.md
 * R11). A feature's messages.ts can add its own; these are the ones more than
 * one screen shows.
 */
const codes = {
  ar: {
    required: 'هذا الحقل مطلوب',
    invalid_email: 'البريد الإلكتروني غير صحيح',
    password_too_short: 'كلمة المرور يجب ألا تقل عن 10 أحرف',
    password_too_long: 'كلمة المرور يجب ألا تزيد عن 128 حرفًا',
    slug_too_short: 'الرابط يجب ألا يقل عن 3 أحرف',
    slug_too_long: 'الرابط يجب ألا يزيد عن 40 حرفًا',
    slug_invalid: 'استخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطة بينها فقط',
    slug_reserved: 'هذا الرابط محجوز، اختر غيره',
    store_code_invalid: 'رمز المتجر 4 حروف إنجليزية',
    store_name_too_long: 'اسم المتجر يجب ألا يزيد عن 80 حرفًا',
    taken: 'مستخدم بالفعل',
    email_taken: 'هذا البريد مسجل بالفعل',
    duplicate_permission: 'صلاحية مكررة',
    network: 'تعذر الاتصال بالخدمة، حاول مرة أخرى',
    too_many_requests: 'محاولات كثيرة، انتظر قليلًا ثم حاول مرة أخرى',
    unknown: 'حدث خطأ غير متوقع، حاول مرة أخرى',
  },
  en: {
    required: 'This field is required',
    invalid_email: 'Enter a valid email address',
    password_too_short: 'Use at least 10 characters',
    password_too_long: 'Use at most 128 characters',
    slug_too_short: 'Use at least 3 characters',
    slug_too_long: 'Use at most 40 characters',
    slug_invalid: 'Use lowercase English letters, digits, and single dashes between them',
    slug_reserved: 'This address is reserved, pick another',
    store_code_invalid: 'The store code is 4 English letters',
    store_name_too_long: 'Use at most 80 characters',
    taken: 'Already taken',
    email_taken: 'This email is already registered',
    duplicate_permission: 'A permission is repeated',
    network: 'Could not reach the service, try again',
    too_many_requests: 'Too many attempts, wait a moment and try again',
    unknown: 'Something went wrong, try again',
  },
} as const

export type KnownCode = keyof (typeof codes)['ar']

export function codeMessage(locale: Locale, code: string | undefined): string {
  const table = codes[locale] as Record<string, string>
  return (code && table[code]) || table.unknown
}

interface ErrorBody {
  code?: string
  message?: string
  fields?: Record<string, string>
}

/** The API's error code, `network` when the request never got an answer. */
export function errorCode(error: unknown): string {
  if (error instanceof ApiError) {
    const body = error.body as ErrorBody | undefined
    if (body?.code) return body.code
    // A proxy answering for an API that is down or restarting (502, 503, 504).
    return error.status >= 502 && error.status <= 504 ? 'network' : 'unknown'
  }
  return 'network'
}

/** Field errors from a 400 or 409 answer, for setError() on a form. */
export function errorFields(error: unknown): Record<string, string> {
  if (error instanceof ApiError) {
    return (error.body as ErrorBody | undefined)?.fields ?? {}
  }
  return {}
}
