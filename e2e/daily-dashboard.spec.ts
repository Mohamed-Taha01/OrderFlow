import { expect, test, type Page } from '@playwright/test';
import { ownClientAddress, PASSWORD, registerAndConfirm, uniqueMerchant } from './support/accounts';
import { mailedLink } from './support/mail';

/**
 * specs/011-daily-dashboard quickstart.md, in Arabic, as the owner: the
 * admin opens on the counters; each counter opens a list of its own length
 * (SC-001); the reviewer setting is turned on from the settings screen, and
 * the preparer's review is refused while a second member's is accepted
 * (scenario 10, SC-004).
 */

async function toDashboard(page: Page) {
  await page.getByRole('link', { name: 'لوحة التحكم' }).first().click();
  await expect(page.getByRole('link', { name: /بانتظار التأكيد/ })).toBeVisible();
}

const counter = (page: Page, label: RegExp) => page.getByRole('link', { name: label });

test('the counters open their lists, and the different-reviewer setting is switched on from the screen', async ({
  page,
  browser,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر اللوحة');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'متجر اللوحة' })).toBeVisible();

  // A new store: every counter at zero.
  await expect(counter(page, /بانتظار التأكيد/)).toContainText('٠');
  await expect(counter(page, /أصناف مخزونها منخفض/)).toContainText('٠');

  // S has 2 units: under the default threshold of 3.
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('قميص قطن');
  await page.getByLabel('السعر الأساسي').fill('400');
  await page.getByLabel('المقاسات').fill('S, M');
  await page.getByLabel('الألوان').fill('White');
  await page.getByLabel('الرصيد الافتتاحي S / White').fill('2');
  await page.getByLabel('الرصيد الافتتاحي M / White').fill('10');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'قميص قطن' })).toBeVisible();

  // A WhatsApp order for M, confirmed by phone: Ready.
  await page.getByRole('link', { name: 'الطلبات' }).first().click();
  await page.getByRole('link', { name: 'طلب جديد' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'طلب جديد' })).toBeVisible();
  await page.getByLabel('المصدر').selectOption('WhatsApp');
  await page.getByLabel('رقم الموبايل').fill('01077778888');
  await page.getByLabel('الاسم بالكامل').fill('سلمى عادل');
  await page.getByLabel('المحافظة').selectOption('Cairo');
  await page.getByLabel('المنطقة').fill('مدينة نصر');
  await page.getByLabel('الشارع').fill('12 شارع عباس العقاد');
  await page.getByRole('searchbox', { name: 'إضافة منتج' }).fill('قميص');
  await page.getByRole('button', { name: /قميص قطن · M \// }).click();
  await page.getByRole('button', { name: 'حفظ الطلب' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/-\d{4}-\d{4}$/);
  const orderUrl = page.url();
  const call = page.getByRole('form', { name: 'التأكيد مع العميل' });
  await call.getByRole('radio', { name: 'أكّد الطلب' }).check();
  await call.getByRole('button', { name: 'تسجيل المحاولة' }).click();
  await expect(page.getByRole('status')).toContainText('جاهز للتجهيز');

  // SC-001: each counter opens a list of the same length.
  await toDashboard(page);
  await expect(counter(page, /جاهز للتجهيز/)).toContainText('١');
  await expect(counter(page, /أصناف مخزونها منخفض/)).toContainText('١');
  await counter(page, /جاهز للتجهيز/).click();
  await expect(page).toHaveURL(/\/orders\?queue=ready$/);
  await expect(page.getByRole('status', { name: 'قائمة من لوحة التحكم' })).toContainText('جاهز للتجهيز');
  await expect(page.getByText('طلب واحد')).toBeVisible();
  await page.getByRole('button', { name: 'إزالة: جاهز للتجهيز' }).click();
  await expect(page).toHaveURL(/\/orders$/);

  await toDashboard(page);
  await counter(page, /أصناف مخزونها منخفض/).click();
  await expect(page.getByRole('heading', { level: 1, name: 'مخزون منخفض' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'قميص قطن' })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: 'S / White' })).toHaveCount(1);

  // A second member who may only review.
  await page.getByRole('link', { name: 'فريق العمل' }).click();
  await page.getByRole('button', { name: 'إضافة موظف' }).click();
  const reviewerEmail = `reviewer-${merchant.slug}@example.com`;
  await page.getByLabel('البريد الإلكتروني').fill(reviewerEmail);
  await page.getByLabel('مراجعة التجهيز').check();
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('أضفنا الموظف وأرسلنا له رابط الدعوة.')).toBeVisible();

  // Scenario 10 through the screen: the owner turns the setting on.
  await page.getByRole('link', { name: 'الإعدادات' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'الإعدادات' })).toBeVisible();
  const setting = page.getByRole('checkbox', { name: 'المراجع يجب أن يكون شخصًا غير من جهّز الطلب' });
  await expect(setting).not.toBeChecked();
  await setting.check();
  await page.getByRole('button', { name: 'حفظ', exact: true }).click();
  await expect(page.getByText('تم حفظ الإعدادات')).toBeVisible();

  // The owner prepares the order, then may not review it.
  await page.goto(orderUrl);
  await page.getByRole('link', { name: 'شاشة التجهيز' }).click();
  await page.getByRole('button', { name: 'ابدأ التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('بدأ التجهيز.');
  const preparationUrl = page.url();
  const line = page.getByRole('listitem').filter({ hasText: /قميص قطن/ });
  await line.getByRole('button', { name: 'تسجيل التجهيز' }).click();
  await expect(page.getByRole('status')).toContainText('تم تسجيل التجهيز.');
  // The week-9 screen reads the setting: no review button for the preparer, and the reason.
  await expect(line.getByText('هذا المتجر يطلب مراجعًا غير المجهِّز.')).toBeVisible();
  await expect(line.getByRole('button', { name: 'مراجعة: سليم' })).toHaveCount(0);

  // The second member reviews it.
  const reviewer = await (await browser.newContext()).newPage();
  await ownClientAddress(reviewer);
  await reviewer.goto(await mailedLink(reviewerEmail, '/accept-invitation'));
  await reviewer.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await reviewer.getByRole('button', { name: 'حفظ والدخول' }).click();
  await expect(reviewer.getByRole('heading', { level: 1, name: 'متجر اللوحة' })).toBeVisible();
  // No settings link without settings.manage, and the counters still show.
  await expect(reviewer.getByRole('link', { name: 'الإعدادات' })).toHaveCount(0);
  await expect(reviewer.getByRole('link', { name: /جاري التجهيز/ })).toContainText('١');
  await reviewer.goto(preparationUrl);
  const reviewerLine = reviewer.getByRole('listitem').filter({ hasText: /قميص قطن/ });
  await reviewerLine.getByRole('button', { name: 'مراجعة: سليم' }).click();
  await expect(reviewer.getByRole('status')).toContainText('رُوجع البند.');
});
