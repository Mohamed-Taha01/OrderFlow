import { ownerWithStore } from './accounts';
import type { TestApp } from './app';
import { skuOf } from './admin-orders';
import { addImage, createCategory, createProduct } from './storefront';

/** A 1×1 PNG. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

export interface SeededStore {
  owner: Owner;
  storeId: string;
  slug: string;
  categoryId: string;
  categoryName: string;
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  imageId: string;
}

async function seed(t: TestApp, label: string): Promise<SeededStore> {
  const owner = await ownerWithStore(t);
  const stamp = `${label}${Date.now().toString(36)}`;
  const categoryName = `Category ${stamp}`;
  const productName = `Product ${stamp}`;
  const categoryId = await createCategory(t.db, owner.storeId, { name: categoryName });
  const product = await createProduct(t.db, owner.storeId, {
    name: productName,
    categoryId,
    variants: [{ physical: 2 }],
  });
  const image = await addImage(t.db, owner.storeId, product.id);
  // The logo through its route, so its file sits on the in-memory disk.
  await owner.agent.put('/api/admin/settings/logo').attach('file', PNG, 'logo.png').expect(200);
  return {
    owner,
    storeId: owner.storeId,
    slug: owner.store.slug,
    categoryId,
    categoryName,
    productId: product.id,
    productName,
    variantId: product.variantIds[0],
    sku: await skuOf(t.db, product.variantIds[0]),
    imageId: image.id,
  };
}

/**
 * Two stores with the same kinds of records (specs/012-release-candidate
 * research.md R10), for the routes test/scenario-12-tenant-isolation.e2e-spec.ts
 * does not already cover: the catalog lists, category creation, and the logo.
 */
export async function seedTwoStores(t: TestApp): Promise<{ a: SeededStore; b: SeededStore }> {
  return { a: await seed(t, 'A'), b: await seed(t, 'B') };
}
