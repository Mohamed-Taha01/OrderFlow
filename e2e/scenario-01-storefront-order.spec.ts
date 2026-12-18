import { expect, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * plan.md §17 scenario 1, the storefront half (specs/005-storefront-checkout
 * FR-037): a customer adds an in-stock pair, checks out as a guest in Arabic
 * with a local mobile number, and gets an order number in the store's format
 * that survives a reload, with the cart emptied. Then the admin half
 * (specs/006-admin-orders FR-039): the merchant finds the order in the list
 * and opens it with the snapshot the customer ordered.
 */
test('a guest orders from the Arabic storefront and keeps the order number', async ({ page }) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الطلبات');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الطلبات' })).toBeVisible();

  // 1. A product with stock.
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص كتان');
  await page.getByLabel('السعر الأساسي').fill('350');
  await page.getByLabel('المقاسات').fill('M');
  await page.getByLabel('الألوان').fill('Black');
  await page.getByLabel('الرصيد الافتتاحي M / Black').fill('5');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'قميص كتان' })).toBeVisible();

  // 2. The Arabic storefront: add a pair, open the cart, check out.
  await page.goto(`/s/${merchant.slug}`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('link', { name: /قميص كتان/ }).click();
  await page.getByRole('button', { name: 'Black' }).click();
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await page.getByRole('button', { name: 'زيادة الكمية' }).click();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByRole('link', { name: 'السلة، ٢ قطع' })).toBeVisible();

  await page.getByRole('link', { name: 'عرض السلة' }).click();
  await expect(page.getByRole('heading', { name: 'سلة المشتريات' })).toBeVisible();
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await page.getByRole('link', { name: 'إتمام الطلب' }).click();

  await page.getByLabel('الاسم بالكامل').fill('منى أحمد');
  await page.getByLabel('رقم الموبايل').fill('01012345678');
  await page.getByLabel('المحافظة').selectOption('Giza');
  await page.getByLabel('المنطقة').fill('الدقي');
  await page.getByLabel('الشارع ورقم العقار').fill('12 شارع التحرير');
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();

  // 3. The confirmation with CODE-YYMM-NNNN.
  await expect(page.getByRole('heading', { name: 'تم استلام طلبك' })).toBeVisible();
  const number = page.getByTestId('order-number');
  await expect(number).toHaveText(new RegExp(`^${merchant.storeCode}-\\d{4}-0001$`));
  const shown = await number.textContent();

  // 4. A reload keeps it.
  await page.reload();
  await expect(page.getByTestId('order-number')).toHaveText(shown ?? '');

  // 5. The cart is empty.
  await expect(page.getByRole('link', { name: 'السلة، ٠ قطع' })).toBeVisible();
  await expect(page.getByTestId('cart-count')).toHaveCount(0);

  // 6. The merchant sees it in the admin, awaiting confirmation, with the snapshot.
  await page.goto('/orders');
  await expect(page.getByRole('heading', { name: 'الطلبات' })).toBeVisible();
  const row = page.getByRole('link', { name: shown ?? '' });
  await expect(row).toBeVisible();
  await expect(page.getByRole('table').getByText('بانتظار التأكيد')).toBeVisible();
  await row.click();
  await expect(page.getByRole('heading', { level: 1, name: shown ?? '' })).toBeVisible();
  await expect(page.getByText('قميص كتان')).toBeVisible();
  await expect(page.getByText('M / Black')).toBeVisible();
  await expect(page.getByText('المتجر', { exact: true })).toBeVisible();
});
