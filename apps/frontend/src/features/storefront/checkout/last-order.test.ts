import { beforeEach, describe, expect, it } from 'vitest'
import { readLastOrder, saveLastOrder } from './last-order'
import { confirmation } from './test-support'

beforeEach(() => localStorage.clear())

describe('last order on this device', () => {
  it('keeps the confirmation per store', () => {
    saveLastOrder('runx', confirmation())
    expect(readLastOrder('runx')).toEqual(confirmation())
    expect(readLastOrder('other')).toBeNull()
  })

  it('is overwritten by the next order in the same store', () => {
    saveLastOrder('runx', confirmation())
    saveLastOrder('runx', confirmation({ orderNumber: 'RUNX-2612-0002' }))
    expect(readLastOrder('runx')?.orderNumber).toBe('RUNX-2612-0002')
  })

  it('holds no name, phone, or address', () => {
    saveLastOrder('runx', confirmation())
    const raw = localStorage.getItem('orderflow-last-order:runx') ?? ''
    expect(raw).not.toMatch(/phone|fullName|street|governorate/)
  })

  it('ignores a record it cannot read', () => {
    localStorage.setItem('orderflow-last-order:runx', '{not json')
    expect(readLastOrder('runx')).toBeNull()
    localStorage.setItem('orderflow-last-order:runx', JSON.stringify({ orderNumber: 7 }))
    expect(readLastOrder('runx')).toBeNull()
  })
})
