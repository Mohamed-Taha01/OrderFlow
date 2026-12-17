import { describe, expect, it } from 'vitest'
import { resolveAddress, storePath } from './store-address'

const at = (href: string) => new URL(href)

describe('resolveAddress', () => {
  describe('production (orderflow.com)', () => {
    const domain = 'orderflow.com'

    it('app.orderflow.com is the admin', () => {
      expect(resolveAddress(at('https://app.orderflow.com/members'), domain)).toEqual({
        surface: 'admin',
      })
    })

    it('a store subdomain is its storefront', () => {
      expect(resolveAddress(at('https://runx.orderflow.com/'), domain)).toEqual({
        surface: 'storefront',
        slug: 'runx',
        basePath: '/',
      })
    })

    it('the bare domain and www are not stores', () => {
      expect(resolveAddress(at('https://orderflow.com/'), domain).surface).toBe('admin')
      expect(resolveAddress(at('https://www.orderflow.com/'), domain).surface).toBe('admin')
    })

    it('a subdomain that is not a valid slug is not a store', () => {
      expect(resolveAddress(at('https://a.b.orderflow.com/'), domain).surface).toBe('admin')
    })
  })

  describe('local development (/s/{slug})', () => {
    const domain = 'localhost'

    it('/s/runx is the storefront of runx', () => {
      expect(resolveAddress(at('http://localhost:5173/s/runx/products'), domain)).toEqual({
        surface: 'storefront',
        slug: 'runx',
        basePath: '/s/runx',
      })
    })

    it('works on 127.0.0.1 as well', () => {
      expect(resolveAddress(at('http://127.0.0.1:5173/s/runx'), domain)).toEqual({
        surface: 'storefront',
        slug: 'runx',
        basePath: '/s/runx',
      })
    })

    it('everything else is the admin', () => {
      expect(resolveAddress(at('http://localhost:5173/'), domain)).toEqual({ surface: 'admin' })
      expect(resolveAddress(at('http://localhost:5173/sign-in'), domain)).toEqual({
        surface: 'admin',
      })
    })

    it('/s/ with an invalid slug is the admin', () => {
      expect(resolveAddress(at('http://localhost:5173/s/Not_A_Slug'), domain).surface).toBe(
        'admin',
      )
    })
  })
})

describe('storePath', () => {
  it('puts a page under the storefront base path', () => {
    expect(storePath('/', 'cart')).toBe('/cart')
    expect(storePath('/s/runx', 'cart')).toBe('/s/runx/cart')
    expect(storePath('/s/runx/', 'order-placed')).toBe('/s/runx/order-placed')
  })
})
