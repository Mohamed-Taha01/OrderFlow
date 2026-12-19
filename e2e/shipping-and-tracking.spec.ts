import { expect, test, type Page } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/010-shipping-tracking quickstart.md steps 1–5 and 7, in Arabic, as
 * the owner: one packed line leaves with the customer's agreement while the
 * other stays; the storefront shows both lists; the rest leaves; one
 * shipment fails then is delivered, the other is delivered; the order is
 * delivered and can no longer be cancelled.
 */

const PHONE = '01033334444';

/** A WhatsApp order for the given sizes, confirmed by phone with no deposit: Ready. */
async function readyOrder(page: Page, sizes: string[]): Promise<{ url: string; number: string }> {
  await page.getByRole('link', { name: 'الطلبات' }).first().click();
  await page.getByRole('link', { name: 'طلب جديد' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'طلب جديد' })).toBeVisible();
  await page.getByLabel('المصدر').selectOption('WhatsApp');
  await page.getByLabel('رقم الموبايل').fill(PHONE);
  await page.getByLabel('الاسم بالكامل').fill('سلمى عادل');
  await page.getByLabel('المحافظة').selectOption('Cairo');
  await page.getByLabel('المنطقة').fill('مدينة نصر');
  await page.getByLabel('الشارع').fill('12 شارع عباس العقاد');
  for (const size of sizes) {
    await page.getByRole('searchbox', { name: 'إضافة منتج' }).fill('قميص');
    await page.getByRole('button', { name: new RegExp(`قميص قطن · ${size} /`) }).click();
  }
  await page.getByRole('button', { name: 'حفظ الطلب' }).click();
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/-\d{4}-\d{4}$/);
  const number = (await heading.textContent())?.trim() ?? '';

  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');
  return { url: page.url(), number };
}

const lineOf = (page: Page, size: string) =>
  page.getByRole('listitem').filter({ hasText: /قميص قطن/ }).filter({ hasText: new RegExp(`${size} · White`) });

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

async function setStatus(page: Page, courier: string, button: string, done: string) {
  const record = page.getByRole('article', { name: courier });
  await record.getByRole('button', { name: button }).click();
  await record.getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByRole('status')).toContainText(done);
}

test('a partial shipment, the customer’s tracking, the rest, a failure then delivery, and the order delivered', async ({
  page,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الشحن');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الشحن' })).toBeVisible();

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

  const order = await readyOrder(page, ['S', 'M']);

  // 1. Prepared: both lines picked, only S reviewed and packed.
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await page.getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('بدأ التجهيز.');
  await pick(page, 'S');
  await pick(page, 'M');
  await reviewAndPack(page, 'S');

  // 2. S leaves with the customer's agreement; M stays.
  await page.getByRole('link', { name: 'تسليم لشركة الشحن' }).click();
  const form = page.getByRole('form', { name: 'تسليم لشركة الشحن' });
  await expect(form.getByRole('checkbox')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'يبقى في التجهيز' })).toContainText('M');
  await form.getByLabel('شركة الشحن').fill('بوسطة');
  await form.getByLabel('رقم التتبع (اختياري)').fill('BST-99812');
  await form.getByRole('button', { name: 'تسليم لشركة الشحن' }).click();
  await expect(form.getByText('بنود ستبقى بعد هذه الشحنة: سجّل موافقة العميل')).toBeVisible();
  await form.getByLabel('موافقة العميل على الشحن الجزئي').fill('وافقت بالهاتف على استلام الباقي لاحقًا');
  await form.getByRole('button', { name: 'تسليم لشركة الشحن' }).click();
  await expect(page.getByRole('status')).toContainText('سُلّمت الشحنة لشركة الشحن');
  const first = page.getByRole('article', { name: 'بوسطة' });
  await expect(first).toContainText('سلمى عادل');
  await expect(first).toContainText('+201033334444');
  await expect(first).toContainText('BST-99812');
  const shippingUrl = page.url();

  // 3. The customer sees both lists, in Arabic.
  await page.goto(`/s/${merchant.slug}/track?number=${encodeURIComponent(order.number)}`);
  await expect(page.getByLabel('رقم الطلب')).toHaveValue(order.number);
  await page.getByLabel('رقم الموبايل').fill(PHONE);
  await page.getByRole('button', { name: 'تتبع الطلب' }).click();
  await expect(page.getByTestId('label')).toHaveText('تم شحن جزء من الطلب');
  await expect(page.getByRole('list', { name: 'قيد التجهيز' })).toContainText('قميص قطن');
  await expect(page.getByRole('article', { name: 'الشحنة ١' })).toContainText('BST-99812');
  await expect(page.getByText('مدينة نصر')).toHaveCount(0);

  // 4. M is reviewed and packed, and leaves without a note.
  await page.goto(order.url);
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await reviewAndPack(page, 'M');
  await page.getByRole('link', { name: 'تسليم لشركة الشحن' }).click();
  const rest = page.getByRole('form', { name: 'تسليم لشركة الشحن' });
  await expect(rest.getByLabel('موافقة العميل على الشحن الجزئي')).toHaveCount(0);
  await rest.getByLabel('شركة الشحن').fill('J&T');
  await rest.getByRole('button', { name: 'تسليم لشركة الشحن' }).click();
  await expect(page.getByRole('status')).toContainText('سُلّمت الشحنة لشركة الشحن');
  await expect(page.getByRole('form', { name: 'تسليم لشركة الشحن' })).toHaveCount(0);

  // 5. The first fails, then is delivered; the second is delivered.
  await page.goto(shippingUrl);
  await setStatus(page, 'بوسطة', 'فشل التوصيل', 'سُجّل فشل التوصيل.');
  await setStatus(page, 'بوسطة', 'تم التسليم للعميل', 'سُجّل التسليم.');
  await setStatus(page, 'J&T', 'تم التسليم للعميل', 'سُجّل التسليم.');

  // 7. The order is delivered, and cancel is gone.
  await page.goto(order.url);
  await expect(page.getByText('تم التسليم').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'إلغاء الطلب' })).toHaveCount(0);
  const history = page.getByRole('region', { name: 'سجل الطلب' });
  await expect(history).toContainText('سُلّمت شحنة لشركة الشحن');
  await expect(history).toContainText('فشل توصيل شحنة');
  await expect(history).toContainText('سُلّمت شحنة للعميل');
});
