import { expect, type Page, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * specs/003-product-catalog quickstart § 4, SC-008: a new merchant's first
 * product, with two variants and their opening stock, shows available equal
 * to physical, in Arabic and then in English.
 */
test('a merchant creates a first product with opening stock and a photo, in Arabic and English', async ({ page }) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر المنتجات');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر المنتجات' })).toBeVisible();

  const started = Date.now();
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await expect(page.getByText('لا توجد منتجات بعد. أضف أول منتج.')).toBeVisible();
  await page.getByRole('link', { name: 'منتج جديد' }).click();

  await page.getByLabel('اسم المنتج').fill('Linen Tee');
  await page.getByLabel('السعر الأساسي').fill('250');
  await page.getByLabel('المقاسات').fill('M, L');
  await page.getByLabel('الألوان').fill('Black');
  await expect(page.getByLabel('SKU M / Black')).toHaveValue('LINENTEE-BLA-M');
  await page.getByLabel('الرصيد الافتتاحي M / Black').fill('10');
  await page.getByLabel('الرصيد الافتتاحي L / Black').fill('4');
  // The photo is picked on the same page; it uploads once the product exists.
  await page.getByLabel('اختيار صور').setInputFiles({ name: 'black.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByLabel('لون الصورة 1')).toHaveValue('Black');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();

  await expect(page.getByRole('heading', { name: 'Linen Tee' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Black' })).toBeVisible();
  await expect(page.getByText('لا توجد صورة للون Black')).toHaveCount(0);
  test.info().annotations.push({
    type: 'SC-001 product with opening stock and a photo (automated)',
    description: `${Date.now() - started} ms`,
  });
  await expectBalance(page, 'LINENTEE-BLA-M', 10, 'ar-EG');
  await expectBalance(page, 'LINENTEE-BLA-L', 4, 'ar-EG');

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Variants and stock' })).toBeVisible();
  await expectBalance(page, 'LINENTEE-BLA-M', 10, 'en-EG');

  await page.getByRole('button', { name: 'Stock LINENTEE-BLA-M' }).click();
  await expect(page.getByRole('cell', { name: 'Opening balance', exact: true })).toBeVisible();
});

/** The variant's row: physical (5th cell) and available (7th) both equal `quantity`, as the locale writes it. */
async function expectBalance(page: Page, sku: string, quantity: number, locale: string) {
  const written = new Intl.NumberFormat(locale).format(quantity);
  const cells = page.getByRole('row').filter({ hasText: sku }).getByRole('cell');
  await expect(cells.nth(4)).toHaveText(written);
  await expect(cells.nth(5)).toHaveText(new Intl.NumberFormat(locale).format(0));
  await expect(cells.nth(6)).toHaveText(written);
}
