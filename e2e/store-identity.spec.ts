import { expect, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/012-release-candidate US1 and US2 (T042): the owner sets the store's
 * identity from the settings screen and uploads a logo. A visitor with no
 * locale chosen opens the storefront in the store's default, English LTR,
 * with the identity in the header and footer; switching to Arabic survives a
 * reload. When the owner removes the logo, the storefront shows the initial.
 */

/** A 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('the owner sets the identity and the storefront shows it in English and Arabic', async ({
  page,
  browser,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الهوية');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الهوية' })).toBeVisible();

  // 1. The owner sets the identity.
  await page.goto('/settings');
  const form = page.getByRole('form', { name: 'هوية المتجر' });
  await form.getByLabel('اسم المتجر').fill('Nile Threads');
  await form.getByLabel('لون المتجر').fill('#0f766e');
  await form.getByLabel('لغة المتجر الافتراضية').selectOption('en');
  await form.getByLabel('نبذة عن المتجر').fill('Cotton shirts made in Mahalla.');
  await form.getByLabel('رقم الموبايل').fill('01012345678');
  await form.getByRole('button', { name: 'حفظ الهوية' }).click();
  await expect(form.getByRole('status')).toContainText('تم حفظ الإعدادات');
  // The admin's own header shows the new name without a reload.
  await expect(page.locator('aside').getByText('Nile Threads')).toBeVisible();

  // 2. And uploads a logo.
  await page.getByLabel('شعار المتجر').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('button', { name: 'تغيير الشعار' })).toBeVisible();

  // 3. A new visitor sees it in English, left to right.
  const visitor = await browser.newContext();
  const shop = await visitor.newPage();
  await shop.goto(`/s/${merchant.slug}`);
  await expect(shop.locator('html')).toHaveAttribute('dir', 'ltr');
  const header = shop.locator('header');
  await expect(header).toContainText('Nile Threads');
  await expect(header.locator('img')).toHaveCount(1);
  // The image really loads: the files route serves the logo's key.
  await expect
    .poll(() => header.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(shop.locator('div[style*="--primary"]').first()).toHaveAttribute('style', /#0f766e/);
  const footer = shop.locator('footer');
  await expect(footer).toContainText('Cotton shirts made in Mahalla.');
  const contact = shop.getByRole('region', { name: 'Contact us' });
  await expect(contact.getByRole('link', { name: /Call/ })).toHaveAttribute('href', 'tel:+201012345678');
  await expect(contact.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/201012345678');

  // 4. Arabic, chosen by the visitor, stays after a reload.
  await header.getByRole('button').first().click();
  await expect(shop.locator('html')).toHaveAttribute('dir', 'rtl');
  await shop.reload();
  await expect(shop.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(shop.getByRole('region', { name: 'تواصل معنا' })).toBeVisible();

  // 5. The owner removes the logo; the storefront shows the initial.
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'إزالة الشعار' }).click();
  await expect(page.getByRole('button', { name: 'رفع شعار' })).toBeVisible();
  await shop.reload();
  await expect(header).toContainText('Nile Threads');
  await expect(header.locator('img')).toHaveCount(0);
  await expect(header).toContainText('N');

  await visitor.close();
});
