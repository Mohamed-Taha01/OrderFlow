import type { StorefrontImage, StorefrontProduct, StorefrontVariant } from '@orderflow/shared'

/** The product page's size and color choice, and the photos it shows (US2). */

export interface Choice {
  size?: string
  color?: string
}

/**
 * Keeps only values the product offers, and fills an option that has a single
 * value, so a product with one variant needs no choice (US2 scenario 7).
 */
export function effectiveChoice(product: StorefrontProduct, choice: Choice): Choice {
  const pick = (values: string[], value?: string) =>
    values.length === 1 ? values[0] : value && values.includes(value) ? value : undefined
  return { size: pick(product.sizes, choice.size), color: pick(product.colors, choice.color) }
}

/** The variant a full choice names, or none until every option the product has is chosen. */
export function chosenVariant(product: StorefrontProduct, choice: Choice): StorefrontVariant | undefined {
  const needsSize = product.sizes.length > 0
  const needsColor = product.colors.length > 0
  if ((needsSize && !choice.size) || (needsColor && !choice.color)) return undefined
  return product.variants.find(
    (variant) => (!needsSize || variant.size === choice.size) && (!needsColor || variant.color === choice.color),
  )
}

/**
 * The photos for the chosen color, else the general ones, else a placeholder
 * (FR-018). Before any color is chosen, the general photos show, or every
 * photo when the product has only color photos.
 */
export function photosFor(images: readonly StorefrontImage[], color?: string): StorefrontImage[] {
  if (color) {
    const own = images.filter((image) => image.color === color)
    if (own.length > 0) return own
  }
  const general = images.filter((image) => image.color === null)
  if (general.length > 0 || color) return general
  return [...images]
}

