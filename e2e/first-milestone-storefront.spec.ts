import { expect, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * plan.md §18 first milestone, SC-001 (specs/004-storefront FR-028): a
 * product with variants and stock, entered in the admin, shows on the Arabic
 * storefront with the store's identity and each pair's availability; English
 * reads left to right and survives a reload.
 */
test('a product entered in the admin shows on the Arabic storefront with its stock', async ({ page }) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الواجهة');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الواجهة' })).toBeVisible();

  // Two colors, two sizes: black S has 0, black M has 2, the white pairs have 10.
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص كتان');
  await page.getByLabel('السعر الأساسي').fill('350');
  await page.getByLabel('المقاسات').fill('S, M');
  await page.getByLabel('الألوان').fill('Black, White');
  await page.getByLabel('الرصيد الافتتاحي S / Black').fill('0');
  await page.getByLabel('الرصيد الافتتاحي M / Black').fill('2');
  await page.getByLabel('الرصيد الافتتاحي S / White').fill('10');
  await page.getByLabel('الرصيد الافتتاحي M / White').fill('10');
  await page.getByLabel('اختيار صور').setInputFiles([
    { name: 'black.png', mimeType: 'image/png', buffer: PNG },
    { name: 'white.png', mimeType: 'image/png', buffer: PNG },
  ]);
  await page.getByLabel('لون الصورة 1').selectOption('Black');
  await page.getByLabel('لون الصورة 2').selectOption('White');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'قميص كتان' })).toBeVisible();

  // The storefront, in Arabic, right to left, with the store's name.
  await page.goto(`/s/${merchant.slug}`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('link', { name: 'متجر الواجهة' })).toBeVisible();
  await page.getByRole('link', { name: /قميص كتان/ }).click();

  await expect(page.getByRole('heading', { name: 'قميص كتان' })).toBeVisible();
  await page.getByRole('button', { name: 'Black' }).click();
  await expect(page.getByRole('button', { name: 'S (غير متوفر)' })).toBeDisabled();
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await expect(page.getByText('آخر ٢ قطع')).toBeVisible();

  // The photo follows the color.
  const blackPhoto = await page.getByRole('img', { name: 'قميص كتان' }).first().getAttribute('src');
  await page.getByRole('button', { name: 'White' }).click();
  await expect(page.getByText('متوفر', { exact: true })).toBeVisible();
  // An in-stock pair can go to the cart (week 5); the cart starts empty.
  await expect(page.getByRole('button', { name: 'أضف إلى السلة' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'السلة، ٠ قطع' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'قميص كتان' }).first()).not.toHaveAttribute('src', blackPhoto ?? '');

  // English, left to right, kept for this store after a reload.
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByText('In stock', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'قميص كتان' })).toBeVisible();
});
