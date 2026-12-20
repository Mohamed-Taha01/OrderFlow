import { expect, test, type Page } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/012-release-candidate US3 (plan.md §17 scenarios 1, 2, 7, 8, 9, 15;
 * §21): the full order cycle on one store, in Arabic. A guest orders two
 * sizes from the storefront; the merchant confirms with a deposit and
 * receives it, which reserves both pieces; the customer tracks it as
 * confirmed; both lines are picked, one is reviewed and packed and leaves
 * with the customer's agreement; the customer sees a partial shipment; the
 * rest leaves; both shipments are delivered; the customer sees it delivered
 * and the merchant can no longer cancel it.
 */

const PHONE = '01012345678';
const ONE = /^[1١]$/;
const FOUR = /^[4٤]$/;
const FIVE = /^[5٥]$/;

const lineOf = (page: Page, size: string) =>
  page
    .getByRole('listitem')
    .filter({ hasText: /قميص قطن/ })
    .filter({ hasText: new RegExp(`${size} · White`) });

async function pick(page: Page, size: string) {
  await lineOf(page, size).getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('تم تسجيل التجهيز.');
}

async function reviewAndPack(page: Page, size: string) {
  const line = lineOf(page, size);
  await line.getByRole('button', { name: 'مراجعة: سليم' }).click();
  await expect(page.getByRole('status')).toContainText('رُوجع البند.');
  await line.getByRole('button', { name: 'تغليف' }).click();
  await expect(page.getByRole('status')).toContainText('غُلّف البند.');
}

async function handOver(page: Page, courier: string, agreement?: string) {
  await page.getByRole('link', { name: 'تسليم لشركة الشحن' }).click();
  const form = page.getByRole('form', { name: 'تسليم لشركة الشحن' });
  await form.getByLabel('شركة الشحن').fill(courier);
  if (agreement) {
    await form.getByLabel('موافقة العميل على الشحن الجزئي').fill(agreement);
  }
  await form.getByRole('button', { name: 'تسليم لشركة الشحن' }).click();
  await expect(page.getByRole('status')).toContainText('سُلّمت الشحنة لشركة الشحن');
}

async function delivered(page: Page, courier: string) {
  const record = page.getByRole('article', { name: courier });
  await record.getByRole('button', { name: 'تم التسليم للعميل' }).click();
  await record.getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByRole('status')).toContainText('سُجّل التسليم.');
}

async function track(page: Page, slug: string, number: string, label: string) {
  await page.goto(`/s/${slug}/track?number=${encodeURIComponent(number)}`);
  await page.getByLabel('رقم الموبايل').fill(PHONE);
  await page.getByRole('button', { name: 'تتبع الطلب' }).click();
  await expect(page.getByTestId('label')).toHaveText(label);
}

async function stockOf(page: Page, productUrl: string, size: string) {
  await page.goto(productUrl);
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: size, exact: true }) });
  const cells = row.getByRole('cell');
  return {
    physical: cells.nth(4),
    reserved: cells.nth(5),
    available: cells.nth(6),
  };
}

test('storefront order → deposit → picking → review → partial shipment → handover → delivery → tracking', async ({
  page,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الدورة');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الدورة' })).toBeVisible();

  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص قطن');
  await page.getByLabel('السعر الأساسي').fill('400');
  await page.getByLabel('المقاسات').fill('S, M');
  await page.getByLabel('الألوان').fill('White');
  await page.getByLabel('الرصيد الافتتاحي S / White').fill('5');
  await page.getByLabel('الرصيد الافتتاحي M / White').fill('5');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'قميص قطن' })).toBeVisible();
  const productUrl = page.url();

  // 1. A guest orders S and M from the Arabic storefront.
  await page.goto(`/s/${merchant.slug}`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('link', { name: /قميص قطن/ }).click();
  await page.getByRole('button', { name: 'White' }).click();
  await page.getByRole('button', { name: 'S', exact: true }).click();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByRole('link', { name: 'السلة، ١ قطع' })).toBeVisible();
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByRole('link', { name: 'السلة، ٢ قطع' })).toBeVisible();

  await page.getByRole('link', { name: 'عرض السلة' }).click();
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
  await page.getByRole('link', { name: 'إتمام الطلب' }).click();
  await page.getByLabel('الاسم بالكامل').fill('منى أحمد');
  await page.getByLabel('رقم الموبايل').fill(PHONE);
  await page.getByLabel('المحافظة').selectOption('Giza');
  await page.getByLabel('المنطقة').fill('الدقي');
  await page.getByLabel('الشارع ورقم العقار').fill('12 شارع التحرير');
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(page.getByRole('heading', { name: 'تم استلام طلبك' })).toBeVisible();
  const number = (await page.getByTestId('order-number').textContent())?.trim() ?? '';
  expect(number).toMatch(new RegExp(`^${merchant.storeCode}-\\d{4}-0001$`));

  // Nothing is reserved before confirmation.
  let stock = await stockOf(page, productUrl, 'S');
  await expect(stock.reserved).toHaveText(/^[0٠]$/);

  // 2. The merchant confirms with a deposit, then receives it.
  await page.goto('/orders');
  await page.getByRole('link', { name: number }).click();
  await expect(page.getByRole('heading', { level: 1, name: number })).toBeVisible();
  const orderUrl = page.url();
  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('checkbox', { name: 'طلب عربون قبل الحجز' }).click();
  await call.getByLabel('المبلغ').fill('200');
  await call.getByLabel('وسيلة التحويل').fill('فودافون كاش');
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('بانتظار العربون');
  await page.getByRole('region', { name: 'العربون' }).getByRole('button', { name: 'تم استلام العربون' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');

  // Both pieces are reserved; physical stock is unchanged.
  for (const size of ['S', 'M']) {
    stock = await stockOf(page, productUrl, size);
    await expect(stock.physical).toHaveText(FIVE);
    await expect(stock.reserved).toHaveText(ONE);
    await expect(stock.available).toHaveText(FOUR);
  }

  // 3. The customer sees it confirmed.
  await track(page, merchant.slug, number, 'مؤكد');

  // 4. Both lines picked; only S reviewed and packed.
  await page.goto(orderUrl);
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await page.getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('بدأ التجهيز.');
  await pick(page, 'S');
  await pick(page, 'M');
  await reviewAndPack(page, 'S');

  // 5. S leaves with the customer's agreement; M stays.
  await handOver(page, 'بوسطة', 'وافقت بالهاتف على استلام الباقي لاحقًا');
  const shippingUrl = page.url();

  // Physical stock leaves only at handover.
  stock = await stockOf(page, productUrl, 'S');
  await expect(stock.physical).toHaveText(FOUR);
  await expect(stock.reserved).toHaveText(/^[0٠]$/);
  stock = await stockOf(page, productUrl, 'M');
  await expect(stock.physical).toHaveText(FIVE);
  await expect(stock.reserved).toHaveText(ONE);

  await track(page, merchant.slug, number, 'تم شحن جزء من الطلب');
  await expect(page.getByRole('list', { name: 'قيد التجهيز' })).toContainText('قميص قطن');

  // 6. M is reviewed, packed, and leaves.
  await page.goto(orderUrl);
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await reviewAndPack(page, 'M');
  await handOver(page, 'J&T');

  // 7. Both shipments are delivered.
  await page.goto(shippingUrl);
  await delivered(page, 'بوسطة');
  await delivered(page, 'J&T');

  // 8. The customer sees it delivered; the merchant can no longer cancel it.
  await track(page, merchant.slug, number, 'تم التسليم');
  await page.goto(orderUrl);
  await expect(page.getByText('تم التسليم').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'إلغاء الطلب' })).toHaveCount(0);
});
