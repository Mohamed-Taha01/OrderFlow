import { expect, test, type Page } from '@playwright/test';
import { ownClientAddress, PASSWORD, registerAndConfirm, uniqueMerchant } from './support/accounts';
import { mailedLink } from './support/mail';

/**
 * specs/008-ready-list-picking quickstart.md § Manual walk-through, in
 * Arabic: an employee with the fulfillment preset starts the oldest Ready
 * order, picks one line in full and the other short with a reason (the line
 * is held with a case), and can still start the next order; the owner then
 * takes the first order over, and its history tells the story.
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
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(/-\d{4}-\d{4}$/);
  const number = (await heading.textContent()) ?? '';
  const url = page.url();

  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');
  return { number, url };
}

test('an employee starts and picks, a short line is held, and the owner takes over', async ({
  page,
  browser,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر التجهيز');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر التجهيز' })).toBeVisible();

  // A product in two sizes, five pieces each.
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

  // An employee with the fulfillment preset.
  await page.getByRole('link', { name: 'فريق العمل' }).click();
  await page.getByRole('button', { name: 'إضافة موظف' }).click();
  const staffEmail = `picker-${merchant.slug}@example.com`;
  await page.getByLabel('البريد الإلكتروني').fill(staffEmail);
  await page.getByLabel('ابدأ من نموذج').selectOption('fulfillment');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('أضفنا الموظف وأرسلنا له رابط الدعوة.')).toBeVisible();

  // Two Ready orders, the first with two lines.
  const first = await readyOrder(page, ['S', 'M'], '01033334444');
  const second = await readyOrder(page, ['S'], '01055556666');

  const staff = await (await browser.newContext()).newPage();
  await ownClientAddress(staff);
  await staff.goto(await mailedLink(staffEmail, '/accept-invitation'));
  await staff.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await staff.getByRole('button', { name: 'حفظ والدخول' }).click();
  await expect(staff.getByRole('heading', { name: 'متجر التجهيز' })).toBeVisible();

  // 1. The ready list, oldest first.
  await staff.getByRole('link', { name: 'قائمة الجاهز' }).click();
  await expect(staff.getByRole('heading', { name: 'قائمة الجاهز' })).toBeVisible();
  const rows = staff.getByRole('row').filter({ hasText: merchant.storeCode });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(first.number);
  await expect(rows.nth(1)).toContainText(second.number);

  // 2. Start the first: the preparation page, with the employee as preparer.
  await rows.nth(0).getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(staff).toHaveURL(/\/fulfillment\/orders\/[0-9a-f-]+$/);
  const preparationUrl = staff.url();
  await expect(staff.getByRole('status')).toContainText('بدأ التجهيز.');
  const preparer = staff.getByRole('region', { name: 'المجهِّز الحالي' });
  await expect(preparer).toContainText(staffEmail);
  await expect(staff.getByText('جاري التجهيز').first()).toBeVisible();

  // 3. The S line in full.
  const lineS = staff.getByRole('listitem').filter({ hasText: /قميص قطن/ }).filter({ hasText: /S · White/ });
  await lineS.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(staff.getByRole('status')).toContainText('تم تسجيل التجهيز.');
  await expect(lineS).toContainText('تم التجهيز');
  await expect(lineS.getByRole('form')).toHaveCount(0);

  // 4. The M line short: a reason is required, then the line is held with its case.
  const lineM = staff.getByRole('listitem').filter({ hasText: /قميص قطن/ }).filter({ hasText: /M · White/ });
  await lineM.getByLabel('الكمية الموجودة على الرف').fill('0');
  await lineM.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(lineM.getByText('هذا الحقل مطلوب')).toBeVisible();
  await lineM.getByLabel('سبب النقص').fill('لا توجد قطعة على الرف');
  await lineM.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(staff.getByRole('status')).toContainText('سُجّل النقص وعُلّق السطر.');
  await expect(lineM).toContainText('معلّق');
  await expect(lineM).toContainText('فرق مخزون مفتوح');
  await expect(lineM).toContainText('لا توجد قطعة على الرف');

  // 5. The other order is not stopped.
  await staff.getByRole('link', { name: 'رجوع إلى قائمة الجاهز' }).click();
  const left = staff.getByRole('row').filter({ hasText: merchant.storeCode });
  await expect(left).toHaveCount(1);
  await expect(left).toContainText(second.number);
  await left.getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(staff.getByRole('region', { name: 'المجهِّز الحالي' })).toContainText(staffEmail);

  // 6. The owner takes the first order over; the S pick still names the employee.
  await page.goto(preparationUrl);
  await expect(page.getByText('شخص آخر يجهّز هذا الطلب. استلم التجهيز لتكمل.')).toBeVisible();
  await page.getByRole('button', { name: 'استلام التجهيز' }).click();
  await expect(page.getByText(new RegExp(`بدلًا من ${staffEmail}`))).toBeVisible();
  await page.getByRole('button', { name: 'تأكيد' }).click();
  await expect(page.getByRole('status')).toContainText('أصبح التجهيز باسمك.');
  await expect(page.getByRole('region', { name: 'المجهِّز الحالي' })).toContainText(merchant.email);
  await expect(
    page.getByRole('listitem').filter({ hasText: /S · White/ }),
  ).toContainText(staffEmail);

  // The employee is no longer the preparer: no pick form, a takeover offer.
  await staff.goto(preparationUrl);
  await expect(staff.getByRole('button', { name: 'استلام التجهيز' })).toBeVisible();
  await expect(staff.getByRole('form')).toHaveCount(0);

  // 7. The order's history.
  await page.goto(first.url);
  const history = page.getByRole('region', { name: 'سجل الطلب' });
  await expect(history).toContainText(`انتقل التجهيز من ${staffEmail} إلى ${merchant.email}`);
  await expect(history).toContainText('جُهّز قميص قطن');
  await expect(history).toContainText('نقص في قميص قطن');
  await expect(history).toContainText('عُلّق بند');

  // 8. English, left to right.
  await page.goto(preparationUrl);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('region', { name: 'Current preparer' })).toContainText(merchant.email);
});
