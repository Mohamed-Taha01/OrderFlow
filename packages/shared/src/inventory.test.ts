import { describe, expect, it } from 'vitest'
import { newVariantSchema } from './catalog'
import {
  adjustmentSchema,
  goodsReceiptSchema,
  lowStockQuerySchema,
  openingBalanceSchema,
  STOCK_QUANTITY_MAX,
} from './inventory'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const codes = (result: { success: boolean; error?: { issues: { message: string; path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => [issue.path.join('.'), issue.message]) ?? []

describe('STOCK_QUANTITY_MAX', () => {
  it('caps one entry at 100,000 units (FR-026)', () => {
    expect(STOCK_QUANTITY_MAX).toBe(100_000)
  })
})

describe('openingBalanceSchema', () => {
  it('takes 0 to 100,000 whole units', () => {
    expect(openingBalanceSchema.parse({ quantity: 0 })).toEqual({ quantity: 0 })
    expect(openingBalanceSchema.parse({ quantity: 100_000 })).toEqual({ quantity: 100_000 })
  })

  it.each([-1, 1.5, 100_001, '5'])('refuses %p as quantity_invalid', (quantity) => {
    expect(codes(openingBalanceSchema.safeParse({ quantity }))).toEqual([['quantity', 'quantity_invalid']])
  })
})

describe('newVariantSchema openingQuantity', () => {
  it('is optional and checked like an opening', () => {
    expect(newVariantSchema.parse({ sku: 'a', size: null, color: null }).openingQuantity).toBeUndefined()
    expect(newVariantSchema.parse({ sku: 'a', openingQuantity: 7 }).openingQuantity).toBe(7)
    expect(codes(newVariantSchema.safeParse({ sku: 'a', openingQuantity: -2 }))).toEqual([
      ['openingQuantity', 'quantity_invalid'],
    ])
  })
})

describe('goodsReceiptSchema', () => {
  it('trims the note and turns an empty one into null', () => {
    const receipt = goodsReceiptSchema.parse({ note: '  ', lines: [{ variantId: id(1), quantity: 3 }] })
    expect(receipt.note).toBeNull()
  })

  it('refuses no lines, a zero quantity, and the same variant twice', () => {
    expect(codes(goodsReceiptSchema.safeParse({ lines: [] }))).toEqual([['lines', 'lines_required']])
    expect(codes(goodsReceiptSchema.safeParse({ lines: [{ variantId: id(1), quantity: 0 }] }))).toEqual([
      ['lines.0.quantity', 'quantity_invalid'],
    ])
    expect(
      codes(
        goodsReceiptSchema.safeParse({
          lines: [
            { variantId: id(1), quantity: 1 },
            { variantId: id(2), quantity: 1 },
            { variantId: id(1), quantity: 2 },
          ],
        }),
      ),
    ).toEqual([['lines.2.variantId', 'duplicate_variant']])
  })

  it('takes at most 50 lines', () => {
    const lines = Array.from({ length: 51 }, (_, index) => ({
      variantId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      quantity: 1,
    }))
    expect(codes(goodsReceiptSchema.safeParse({ lines }))).toEqual([['lines', 'too_many_lines']])
  })
})

describe('adjustmentSchema', () => {
  it('takes a signed quantity and a trimmed reason', () => {
    expect(adjustmentSchema.parse({ quantity: -2, reason: '  Damaged  ' })).toEqual({ quantity: -2, reason: 'Damaged' })
  })

  it('refuses zero and a short reason', () => {
    expect(codes(adjustmentSchema.safeParse({ quantity: 0, reason: 'ok' }))).toEqual([
      ['quantity', 'quantity_zero'],
      ['reason', 'reason_too_short'],
    ])
  })

  it('refuses more than 100,000 either way', () => {
    expect(codes(adjustmentSchema.safeParse({ quantity: -100_001, reason: 'Count' }))).toEqual([
      ['quantity', 'quantity_invalid'],
    ])
  })
})

describe('lowStockQuerySchema (specs/011-daily-dashboard contracts/shared.md)', () => {
  it('defaults to page 1 and reads a page from the address', () => {
    expect(lowStockQuerySchema.parse({})).toEqual({ page: 1 })
    expect(lowStockQuerySchema.parse({ page: '3' })).toEqual({ page: 3 })
  })

  it.each([0, -1, 'x'])('refuses the page %p', (page) => {
    expect(lowStockQuerySchema.safeParse({ page }).success).toBe(false)
  })
})
