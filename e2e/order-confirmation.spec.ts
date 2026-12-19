import { expect, test, type Page } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/007-order-confirmation US6, quickstart steps 1, 2, 4, and 6, in
 * Arabic: an unanswered call leaves the order waiting; a confirmed call with
 * a deposit waits for the transfer; receiving it reserves the last piece, so
 * the storefront shows it sold out; cancelling with a disposition releases it.
 */

async function storefrontSoldOut(page: Page, slug: string, soldOut: boolean) {
  await page.goto(`/s/${slug}`);
  await expect(page.getByRole('link', { name: /حقيبة جلد/ })).toBeVisible();
  await expect(page.getByText('نفدت الكمية')).toHaveCount(soldOut ? 1 : 0);
}

test('a moderator records calls, takes a deposit, reserves, and cancels', async ({
  page,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر التأكيد');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر التأكيد' })).toBeVisible();

  // A product with one piece left.
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('حقيبة جلد');
  await page.getByLabel('السعر الأساسي').fill('800');
  await page.getByLabel('المقاسات').fill('One');
  await page.getByLabel('الألوان').fill('Brown');
  await page.getByLabel('الرصيد الافتتاحي One / Brown').fill('1');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'حقيبة جلد' })).toBeVisible();

  // A complete WhatsApp order for that piece.
  await page.getByRole('link', { name: 'الطلبات' }).first().click();
  await page.getByRole('link', { name: 'طلب جديد' }).click();
  await expect(page).toHaveURL(/\/orders\/new$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'طلب جديد' }),
  ).toBeVisible();
  await page.getByLabel('المصدر').selectOption('WhatsApp');
  await page.getByLabel('رقم الموبايل').fill('01022223333');
  await page.getByLabel('الاسم بالكامل').fill('هالة يوسف');
  await page.getByLabel('المحافظة').selectOption('Cairo');
  await page.getByLabel('المنطقة').fill('المعادي');
  await page.getByLabel('الشارع').fill('9 شارع 77');
  await page.getByRole('searchbox', { name: 'إضافة منتج' }).fill('حقيبة');
  await page.getByRole('button', { name: /حقيبة جلد/ }).click();
  await page.getByRole('button', { name: 'حفظ الطلب' }).click();
  const number = page.getByRole('heading', { level: 1 });
  await expect(number).toHaveText(new RegExp(`^${merchant.storeCode}-\\d{4}-0001$`));
  const orderUrl = page.url();
  await expect(page.getByText('بانتظار التأكيد').first()).toBeVisible();
  await storefrontSoldOut(page, merchant.slug, false);

  // 1. No answer: recorded, still waiting.
  await page.goto(orderUrl);
  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'لم يرد' }).check();
  await call.getByLabel('ملاحظة').fill('الهاتف مغلق');
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('سُجّلت المحاولة');
  const latest = page.getByRole('region', { name: 'آخر محاولة' });
  await expect(latest).toContainText('لم يرد');
  await expect(latest).toContainText('الهاتف مغلق');

  // 2. Confirmed with a deposit: awaiting the deposit, nothing reserved.
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('checkbox', { name: 'طلب عربون قبل الحجز' }).click();
  await call.getByLabel('المبلغ').fill('200');
  await call.getByLabel('وسيلة التحويل').fill('فودافون كاش');
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('بانتظار العربون');
  await expect(page.getByText('بانتظار العربون').first()).toBeVisible();
  await storefrontSoldOut(page, merchant.slug, false);

  // 4. The deposit arrives: reserved and ready; the storefront is sold out.
  await page.goto(orderUrl);
  const deposit = page.getByRole('region', { name: 'العربون' });
  await deposit.getByRole('button', { name: 'تم استلام العربون' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');
  await expect(page.getByText('جاهز للتجهيز').first()).toBeVisible();
  await expect(deposit).toContainText(merchant.email);
  await storefrontSoldOut(page, merchant.slug, true);

  // 6. Cancelled with what happened to the deposit: the piece is back.
  await page.goto(orderUrl);
  await page.getByRole('button', { name: 'إلغاء الطلب' }).click();
  const cancel = page.getByRole('form', { name: 'إلغاء الطلب' });
  await cancel.getByLabel('سبب الإلغاء').fill('العميل سافر');
  await cancel.getByRole('radio', { name: 'رُدّ يدويًا' }).check();
  await cancel.getByRole('button', { name: 'تأكيد الإلغاء' }).click();
  await expect(page.getByRole('status')).toContainText('أُلغي الطلب');
  await expect(page.getByText('ملغي').first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'العربون' })).toContainText('رُدّ يدويًا');
  await expect(page.getByRole('region', { name: 'سجل الطلب' })).toContainText('حُرّر المخزون');
  await storefrontSoldOut(page, merchant.slug, false);
});
