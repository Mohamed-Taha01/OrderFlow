import { expect, test, type Page } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/009-fulfillment-close quickstart.md § Manual walk-through, in
 * Arabic, as the owner: a short pick holds the line; an adjustment returns
 * it; it is picked again, reviewed, and packed. On a second order a short
 * line is agreed as a partial shipment, then cancelled on its own.
 */

/** A WhatsApp order for the given sizes, confirmed by phone with no deposit: Ready. */
async function readyOrder(page: Page, sizes: string[], phone: string) {
  await page.getByRole('link', { name: 'الطلبات' }).first().click();
  await page.getByRole('link', { name: 'طلب جديد' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'طلب جديد' })).toBeVisible();
  await page.getByLabel('المصدر').selectOption('WhatsApp');
  await page.getByLabel('رقم الموبايل').fill(phone);
  await page.getByLabel('الاسم بالكامل').fill('سلمى عادل');
  await page.getByLabel('المحافظة').selectOption('Cairo');
  await page.getByLabel('المنطقة').fill('مدينة نصر');
  await page.getByLabel('الشارع').fill('12 شارع عباس العقاد');
  for (const size of sizes) {
    await page.getByRole('searchbox', { name: 'إضافة منتج' }).fill('قميص');
    await page.getByRole('button', { name: new RegExp(`قميص قطن · ${size} /`) }).click();
  }
  await page.getByRole('button', { name: 'حفظ الطلب' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/-\d{4}-\d{4}$/);
  const url = page.url();

  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');
  return url;
}

/** Opens the order's preparation screen and starts it. */
async function startPreparation(page: Page, orderUrl: string) {
  await page.goto(orderUrl);
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await page.getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('بدأ التجهيز.');
}

const lineOf = (page: Page, size: string) =>
  page.getByRole('listitem').filter({ hasText: /قميص قطن/ }).filter({ hasText: new RegExp(`${size} · White`) });

async function shortPick(page: Page, size: string) {
  const line = lineOf(page, size);
  await line.getByLabel('الكمية الموجودة على الرف').fill('0');
  await line.getByLabel('سبب النقص').fill('لا توجد قطعة على الرف');
  await line.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('سُجّل النقص وعُلّق السطر.');
  await expect(line).toContainText('فرق مخزون مفتوح');
}

test('a held line is adjusted, picked again, reviewed, and packed; another is agreed partial, then cancelled', async ({
  page,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الإقفال');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الإقفال' })).toBeVisible();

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

  const first = await readyOrder(page, ['S'], '01033334444');
  const second = await readyOrder(page, ['S', 'M'], '01055556666');

  // 1. The first order: the S line short, so the order is on hold.
  await startPreparation(page, first);
  await shortPick(page, 'S');
  await expect(page.getByText('معلّق').first()).toBeVisible();
  const lineS = lineOf(page, 'S');
  await expect(lineS).toContainText('الفعلي');

  // The in-preparation list shows the open case, and leads back to the order.
  const preparationUrl = page.url();
  await page.getByRole('link', { name: 'قيد التجهيز' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'قيد التجهيز' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '١ فرق مفتوح' })).toHaveCount(1);
  await page.goto(preparationUrl);

  // 2. An adjustment below reserved is refused; one piece lost is accepted and returns the line.
  await lineS.getByRole('radio', { name: 'تسوية المخزون' }).check();
  await lineS.getByLabel('التغيير في الكمية الفعلية (سالب للنقص)').fill('-4');
  await lineS.getByLabel('السبب', { exact: true }).fill('جرد الرف');
  await lineS.getByRole('button', { name: 'حفظ القرار' }).click();
  await expect(lineS.getByRole('alert')).toContainText('التسوية تنزل الكمية الفعلية تحت المحجوز');
  await lineS.getByLabel('التغيير في الكمية الفعلية (سالب للنقص)').fill('-1');
  await lineS.getByRole('button', { name: 'حفظ القرار' }).click();
  await expect(page.getByRole('status')).toContainText('سُجّلت التسوية ورجع البند للتجهيز.');
  await expect(lineS).toContainText('حُسم الفرق: تسوية المخزون');

  // 3. Picked again in full, reviewed, and packed.
  await lineS.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('تم تسجيل التجهيز.');
  await lineS.getByRole('button', { name: 'مراجعة: سليم' }).click();
  await expect(page.getByRole('status')).toContainText('رُوجع البند.');
  await lineS.getByRole('button', { name: 'تغليف' }).click();
  await expect(page.getByRole('status')).toContainText('غُلّف البند.');
  await expect(lineS).toContainText('غُلّف');
  await expect(lineS.getByRole('button')).toHaveCount(0);

  // The order's history tells it.
  await page.goto(first);
  const history = page.getByRole('region', { name: 'سجل الطلب' });
  await expect(history).toContainText('تسوية مخزون قميص قطن');
  await expect(history).toContainText('حُسم فرق قميص قطن');
  await expect(history).toContainText('رُوجع قميص قطن');
  await expect(history).toContainText('غُلّف قميص قطن');

  // 4. The second order: the M line short, agreed as a partial shipment, then cancelled.
  await startPreparation(page, second);
  await shortPick(page, 'M');
  const lineM = lineOf(page, 'M');
  await lineM.getByRole('radio', { name: 'شحن جزئي بموافقة العميل' }).check();
  await lineM.getByLabel('ملاحظة موافقة العميل').fill('وافقت بالهاتف');
  await lineM.getByRole('button', { name: 'حفظ القرار' }).click();
  await expect(page.getByRole('status')).toContainText('سُجّلت موافقة العميل على الشحن الجزئي.');
  await expect(lineM).toContainText('وافقت بالهاتف');
  await expect(lineM).toContainText('معلّق');

  await lineM.getByRole('radio', { name: 'إلغاء البند' }).check();
  await lineM.getByLabel('سبب الإلغاء').fill('نفد المقاس');
  await lineM.getByRole('button', { name: 'حفظ القرار' }).click();
  await expect(page.getByRole('status')).toContainText('أُلغي البند وفُك حجزه.');
  await expect(lineM).toContainText('محذوف');
  await expect(lineM).not.toContainText('البند معلّق ومحجوز');
  await expect(page.getByText('جاري التجهيز').first()).toBeVisible();

  // 5. English, left to right.
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(lineOf(page, 'M')).toContainText('Discrepancy resolved: Partial shipment agreed');
});
