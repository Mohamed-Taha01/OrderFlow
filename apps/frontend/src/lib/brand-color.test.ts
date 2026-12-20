import { describe, expect, it } from 'vitest'
import { brandTheme, contrast, luminance, readableText, TEXT_CONTRAST } from './brand-color'

describe('brandTheme', () => {
  it('puts black text on a light color and white text on a dark one', () => {
    expect(brandTheme('#fde68a')).toMatchObject({ primary: '#fde68a', primaryForeground: '#000000' })
    expect(brandTheme('#1e3a8a')).toMatchObject({ primary: '#1e3a8a', primaryForeground: '#ffffff' })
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

  it('reads the text on the color at 4.5:1 or more, whatever the color', () => {
    for (const color of ['#fde047', '#7dd3fc', '#ffffff', '#ff7f00', '#808080', '#22c55e', '#1e3a8a', '#000000']) {
      const theme = brandTheme(color)!
      expect(contrast(luminance(theme.primary), luminance(theme.primaryForeground))).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    }
  })
})

describe('readableText', () => {
  const page = luminance('#f9fafc')

  it('keeps a dark color as it is', () => {
    expect(readableText('#1e3a8a')).toBe('#1e3a8a')
    expect(brandTheme('#1e3a8a')?.primaryText).toBe('#1e3a8a')
  })

  it.each(['#fde047', '#7dd3fc', '#ffffff', '#22c55e', '#ff7f00', '#e11d48', '#a3e635'])(
    'darkens %s until it reads at 4.5:1 on the page and on its own tint',
    (color) => {
      const text = readableText(color)
      expect(contrast(luminance(text), page)).toBeGreaterThanOrEqual(TEXT_CONTRAST)
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
      const tint = `#${[[249, r], [250, g], [252, b]].map(([p, c]) => Math.round(p * 0.9 + c * 0.1).toString(16).padStart(2, '0')).join('')}`
      expect(contrast(luminance(text), luminance(tint))).toBeGreaterThanOrEqual(TEXT_CONTRAST)
    },
  )

  it('keeps the hue: a light yellow becomes a dark yellow, not black', () => {
    const text = readableText('#fde047')
    expect(text).not.toBe('#000000')
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16))
    expect(r).toBeGreaterThan(b)
    expect(g).toBeGreaterThan(b)
  })
})
