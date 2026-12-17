import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from './api'

function mockFetch(status: number, body: string) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(body || null, { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('api', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prefixes /api, sends cookies, and parses JSON', async () => {
    const fetchMock = mockFetch(200, '{"ok":true}')

    await expect(api.get('/health')).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    )
  })

  it('sends a JSON body', async () => {
    const fetchMock = mockFetch(201, '{"id":"1"}')

    await api.post('/orders', { name: 'x' })
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.body).toBe('{"name":"x"}')
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' })
  })

  it('uploads FormData as multipart, leaving the boundary to the browser', async () => {
    const fetchMock = mockFetch(201, '{"id":"1"}')
    const form = new FormData()
    form.append('color', 'Black')

    await api.upload('/admin/products/1/images', form)
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.body).toBe(form)
    expect(init.headers).not.toHaveProperty('Content-Type')
  })

  it('throws ApiError with the status and body', async () => {
    mockFetch(409, '{"code":"OUT_OF_STOCK"}')

    const error = await api.post('/orders').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, body: { code: 'OUT_OF_STOCK' } })
  })

  it('keeps a non-JSON error page as text', async () => {
    mockFetch(502, '<html>Bad Gateway</html>')

    await expect(api.get('/health')).rejects.toMatchObject({
      status: 502,
      body: '<html>Bad Gateway</html>',
    })
  })

  it('returns undefined for an empty response', async () => {
    mockFetch(204, '')

    await expect(api.delete('/orders/1')).resolves.toBeUndefined()
  })
})
