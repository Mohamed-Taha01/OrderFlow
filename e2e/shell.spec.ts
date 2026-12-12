import { expect, test } from '@playwright/test';

test('the first screen is Arabic and can switch to English', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(
    page.getByRole('heading', { name: 'OrderFlow' }),
  ).toBeVisible();
  await expect(page.getByText('تشغيل الطلبات والمخزون من مكان واحد')).toBeVisible();

  await page.getByRole('button', { name: 'English' }).click();

  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Orders and inventory in one place')).toBeVisible();
});
