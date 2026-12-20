/**
 * A store's own color on its storefront (specs/004-storefront research.md
 * R9, FR-004, FR-005). Only `#rrggbb` is accepted; anything else keeps the
 * default theme. The text on the color is white or black, whichever reads
 * better by the WCAG contrast ratio. Text in the color itself (prices, links,
 * icons) uses `primaryText`: the same color, darkened only as far as it takes
 * to reach 4.5:1 on the palest background it sits on.
 */

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i

export interface BrandTheme {
  primary: string
  primaryForeground: string
  /** The color for text on the page, readable at WCAG AA (4.5:1). */
  primaryText: string
}

/** WCAG AA for normal text. */
export const TEXT_CONTRAST = 4.5

/** The storefront page background (`--background`, oklch(0.985 0.003 264)). */
const PAGE = '#f9fafc'

/** Text in the color also sits on a 10% tint of it (`bg-primary/10` chips). */
const TINT = 0.1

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

export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

const rgb = (color: string): number[] => {
  const match = HEX.exec(color)
  if (!match) throw new Error(`Not a #rrggbb color: ${color}`)
  return [match[1], match[2], match[3]].map((part) => parseInt(part, 16))
}

const hex = (channels: number[]): string =>
  `#${channels.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`

/** `share` of `top` over `base`, as the browser blends `bg-primary/10`. */
const mix = (base: string, top: string, share: number): string => {
  const b = rgb(base)
  const t = rgb(top)
  return hex(b.map((c, i) => c * (1 - share) + t[i] * share))
}

/**
 * The color darkened toward black in small steps until it reads at 4.5:1 on
 * both the page and its own 10% tint. A color that already does is kept.
 */
export function readableText(color: string): string {
  const tint = luminance(mix(PAGE, color, TINT))
  const floor = Math.min(luminance(PAGE), tint)
  const channels = rgb(color)
  for (let step = 0; step <= 50; step++) {
    const candidate = hex(channels.map((c) => c * (1 - step / 50)))
    if (contrast(luminance(candidate), floor) >= TEXT_CONTRAST) return candidate
  }
  return '#000000'
}

export function brandTheme(primaryColor: string | null | undefined): BrandTheme | null {
  if (!primaryColor || !HEX.test(primaryColor)) return null
  const l = luminance(primaryColor)
  const onWhite = contrast(l, 1)
  const onBlack = contrast(l, 0)
  return {
    primary: primaryColor.toLowerCase(),
    primaryForeground: onWhite >= onBlack ? '#ffffff' : '#000000',
    primaryText: readableText(primaryColor.toLowerCase()),
  }
}
