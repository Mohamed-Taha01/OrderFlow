import { beforeEach, describe, expect, it } from 'vitest'
import { directionFor, storefrontLocaleFor, useUiStore } from './ui-store'

describe('ui store', () => {
  beforeEach(() => {
    localStorage.clear()
    useUiStore.setState({ locale: 'ar', adminLocale: 'ar', storefrontLocale: {} })
  })

  it('starts in Arabic and switches direction with the locale', () => {
    expect(directionFor(useUiStore.getState().locale)).toBe('rtl')
    useUiStore.getState().setLocale('en')
    expect(useUiStore.getState().locale).toBe('en')
    expect(directionFor('en')).toBe('ltr')
  })

  it("keeps each storefront's language apart, and falls back to the store's own", () => {
    expect(storefrontLocaleFor('runx', 'ar')).toBe('ar')
    expect(storefrontLocaleFor('runx', 'en')).toBe('en')

    useUiStore.getState().setStorefrontLocale('runx', 'en')
    expect(useUiStore.getState().locale).toBe('en')
    expect(storefrontLocaleFor('runx', 'ar')).toBe('en')
    expect(storefrontLocaleFor('other', 'ar')).toBe('ar')

    useUiStore.getState().setStorefrontLocale('other', 'ar')
    expect(storefrontLocaleFor('runx', 'ar')).toBe('en')
  })

  it("persists each store's choice apart from the admin's", () => {
    useUiStore.getState().setLocale('ar')
    useUiStore.getState().setStorefrontLocale('runx', 'en')
    const saved = JSON.parse(localStorage.getItem('orderflow-ui') ?? '{}').state
    expect(saved).toEqual({ adminLocale: 'ar', storefrontLocale: { runx: 'en' } })
  })

  it('shows a storefront default without remembering it for the admin', () => {
    useUiStore.getState().showLocale('en')
    expect(useUiStore.getState().locale).toBe('en')
    expect(useUiStore.getState().adminLocale).toBe('ar')
  })

  it("reopens in the admin's language, reading the pre-week-4 key too", async () => {
    localStorage.setItem('orderflow-ui', JSON.stringify({ state: { locale: 'en' }, version: 0 }))
    await useUiStore.persist.rehydrate()
    expect(useUiStore.getState()).toMatchObject({ locale: 'en', adminLocale: 'en', storefrontLocale: {} })
  })
})
