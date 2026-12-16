import { expect, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/** plan.md §17 scenario 14: a merchant registers, confirms the email, and creates a store. */
test.describe('Scenario 14: a merchant creates a store', () => {
  test('registers, confirms the email, creates the store and lands in its admin', async ({ page }) => {
    const merchant = uniqueMerchant();
    await registerAndConfirm(page, merchant.email);

    await page.getByLabel('اسم المتجر').fill('متجر التجربة');
    await page.getByLabel('رابط المتجر').fill(merchant.slug);
    await page.getByLabel('رمز المتجر').fill(merchant.storeCode.toLowerCase());
    await expect(page.getByLabel('رمز المتجر')).toHaveValue(merchant.storeCode);
    await page.getByRole('button', { name: 'إنشاء المتجر' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'متجر التجربة' })).toBeVisible();
    await expect(page.getByText(`/s/${merchant.slug}`)).toBeVisible();
    await expect(page.getByText('المالك').first()).toBeVisible();

    // The session survives a reload: the admin opens straight on the store.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'متجر التجربة' })).toBeVisible();
  });

  test('a second merchant asking for a taken slug sees it under the slug field', async ({ browser }) => {
    const first = uniqueMerchant();
    const second = uniqueMerchant();

    const firstPage = await (await browser.newContext()).newPage();
    await registerAndConfirm(firstPage, first.email);
    await firstPage.getByLabel('اسم المتجر').fill('الأول');
    await firstPage.getByLabel('رابط المتجر').fill(first.slug);
    await firstPage.getByLabel('رمز المتجر').fill(first.storeCode);
    await firstPage.getByRole('button', { name: 'إنشاء المتجر' }).click();
    await expect(firstPage.getByRole('heading', { name: 'الأول' })).toBeVisible();

    const page = await (await browser.newContext()).newPage();
    await registerAndConfirm(page, second.email);
    await page.getByLabel('اسم المتجر').fill('الثاني');
    await page.getByLabel('رابط المتجر').fill(first.slug);
    await page.getByLabel('رمز المتجر').fill(second.storeCode);
    await page.getByRole('button', { name: 'إنشاء المتجر' }).click();

    await expect(page.getByLabel('رابط المتجر')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('مستخدم بالفعل')).toBeVisible();
    await expect(page).toHaveURL(/\/create-store$/);
  });
});
