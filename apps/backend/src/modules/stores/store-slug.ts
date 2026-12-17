import { slugSchema } from '@orderflow/shared';
import { storeNotFound } from './stores.errors';

/**
 * A storefront address's slug, lowercased and checked. A malformed slug is
 * just an unknown store: 404 `store_not_found`, like any other
 * (specs/004-storefront contracts/http-api.md). Shared by every public
 * storefront controller.
 */
export function storeSlug(raw: string): string {
  const slug = slugSchema.safeParse(raw.toLowerCase());
  if (!slug.success) throw storeNotFound();
  return slug.data;
}
