/**
 * A store's own color on its storefront (specs/004-storefront research.md
 * R9, FR-004, FR-005). Only `#rrggbb` is accepted; anything else keeps the
 * default theme. The text on the color is white or black, whichever reads
 * better by the WCAG contrast ratio.
 */

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i

export interface BrandTheme {
  primary: string
  primaryForeground: string
}

function channel(hex: string): number {
  const c = parseInt(hex, 16) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG 2 relative luminance of `#rrggbb`. */
export function luminance(color: string): number {
  const match = HEX.exec(color)
  if (!match) throw new Error(`Not a #rrggbb color: ${color}`)
  return 0.2126 * channel(match[1]) + 0.7152 * channel(match[2]) + 0.0722 * channel(match[3])
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

export function brandTheme(primaryColor: string | null | undefined): BrandTheme | null {
  if (!primaryColor || !HEX.test(primaryColor)) return null
  const l = luminance(primaryColor)
  const onWhite = contrast(l, 1)
  const onBlack = contrast(l, 0)
  return {
    primary: primaryColor.toLowerCase(),
    primaryForeground: onWhite >= onBlack ? '#ffffff' : '#000000',
  }
}
