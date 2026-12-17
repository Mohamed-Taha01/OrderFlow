import { IMAGE_RULES } from '@orderflow/shared';

/** A photo picked in the new-product form, uploaded once the product exists. */
export interface StagedPhoto {
  id: string;
  file: File;
  /** An object URL for the preview; revoke it when the photo leaves the form. */
  preview: string;
  /** One of the product's colors, or null for a general photo. */
  color: string | null;
}

export type PhotoRejection = 'wrongType' | 'tooLarge';

/** The browser's view of a file, checked as a hint: the server reads the bytes (research.md R2). */
export function rejectPhoto(file: {
  type: string;
  size: number;
}): PhotoRejection | null {
  if (!(IMAGE_RULES.contentTypes as readonly string[]).includes(file.type))
    return 'wrongType';
  if (file.size > IMAGE_RULES.maxBytes) return 'tooLarge';
  return null;
}

/** The product's colors in first-seen order, one spelling each, ignoring case (research.md R9). */
export function productColorList(
  rows: readonly { color: string | null }[],
): string[] {
  const seen = new Map<string, string>();
  for (const { color } of rows) {
    if (color && !seen.has(color.toLowerCase()))
      seen.set(color.toLowerCase(), color);
  }
  return [...seen.values()];
}

/** The color as the product spells it, or undefined when the product has no such color. */
export function matchColor(
  colors: readonly string[],
  color: string | null,
): string | null | undefined {
  if (color === null) return null;
  return colors.find((name) => name.toLowerCase() === color.toLowerCase());
}
