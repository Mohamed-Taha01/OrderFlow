import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { codeMessage, errorCode } from './error-messages'

describe('errorCode', () => {
  it('reads the code from the API body', () => {
    expect(errorCode(new ApiError(409, { code: 'email_taken' }))).toBe('email_taken')
  })

  it('reads an API that is down behind the proxy as a connection problem', () => {
    for (const status of [502, 503, 504]) {
      expect(errorCode(new ApiError(status, '<html>Bad Gateway</html>'))).toBe('network')
    }
    expect(codeMessage('ar', errorCode(new ApiError(502, undefined)))).toBe(
      'تعذر الاتصال بالخدمة، حاول مرة أخرى',
    )
  })

  it('keeps anything else unknown, and a failed fetch as a connection problem', () => {
    expect(errorCode(new ApiError(500, undefined))).toBe('unknown')
    expect(errorCode(new TypeError('Failed to fetch'))).toBe('network')
  })
})
