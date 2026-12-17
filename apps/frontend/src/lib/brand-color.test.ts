import { describe, expect, it } from 'vitest'
import { brandTheme, luminance } from './brand-color'

describe('brandTheme', () => {
  it('puts black text on a light color and white text on a dark one', () => {
    expect(brandTheme('#fde68a')).toEqual({ primary: '#fde68a', primaryForeground: '#000000' })
    expect(brandTheme('#1e3a8a')).toEqual({ primary: '#1e3a8a', primaryForeground: '#ffffff' })
    expect(brandTheme('#FFFFFF')?.primaryForeground).toBe('#000000')
    expect(brandTheme('#000000')?.primaryForeground).toBe('#ffffff')
  })

  it.each([null, undefined, '', 'red', '#fff', '#12345g', 'rgb(0,0,0)'])('keeps the default theme for %j', (value) => {
    expect(brandTheme(value)).toBeNull()
  })

  it('computes WCAG luminance', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1)
    expect(luminance('#000000')).toBeCloseTo(0)
  })
})
