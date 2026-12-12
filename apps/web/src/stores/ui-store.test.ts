import { beforeEach, describe, expect, it } from 'vitest'
import { directionFor, useUiStore } from './ui-store'

describe('ui store', () => {
  beforeEach(() => {
    localStorage.clear()
    useUiStore.setState({ locale: 'ar' })
  })

  it('starts in Arabic and switches direction with the locale', () => {
    expect(directionFor(useUiStore.getState().locale)).toBe('rtl')
    useUiStore.getState().setLocale('en')
    expect(useUiStore.getState().locale).toBe('en')
    expect(directionFor('en')).toBe('ltr')
  })
})
