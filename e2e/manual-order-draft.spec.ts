import { expect, test } from '@playwright/test';
import { registerAndConfirm, uniqueMerchant } from './support/accounts';

/**
 * specs/006-admin-orders FR-043, quickstart steps 4–6: the owner types in an
 * Instagram order without an address, it is kept as a numbered draft with
 * what it lacks, the owner completes it later, and finds it by phone.
 */
test('the owner saves an Instagram draft, completes it, and finds it by phone', async ({
  page,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر المسودات');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(
    page.getByRole('heading', { name: 'متجر المسودات' }),
  ).toBeVisible();

  // 1. A product to sell.
  await page.getByRole('link', { name: 'المنتجات' }).first().click();
  await page.getByRole('link', { name: 'منتج جديد' }).click();
  await page.getByLabel('اسم المنتج').fill('فستان صيفي');
  await page.getByLabel('السعر الأساسي').fill('600');
  await page.getByLabel('المقاسات').fill('L');
  await page.getByLabel('الألوان').fill('Blue');
  await page.getByLabel('الرصيد الافتتاحي L / Blue').fill('4');
  await page.getByRole('button', { name: 'إنشاء المنتج' }).click();
  await expect(page.getByRole('heading', { name: 'فستان صيفي' })).toBeVisible();

  // 2. A new order with a phone, a name, and a line, but no address.
  await page.getByRole('link', { name: 'الطلبات' }).first().click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'الطلبات' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'طلب جديد' }).click();
  await expect(page).toHaveURL(/\/orders\/new$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'طلب جديد' }),
  ).toBeVisible();
  await page.getByLabel('المصدر').selectOption('Instagram');
  await page.getByLabel('رقم الموبايل').fill('01155556666');
  await page.getByLabel('الاسم بالكامل').fill('ريم سامي');
  await expect(page).toHaveURL(/\/orders\/new$/);
  await page.getByRole('searchbox', { name: 'إضافة منتج' }).fill('فستان');
  await page.getByRole('button', { name: /فستان صيفي/ }).click();
  const missing = page.getByRole('region', { name: /سيُحفظ كمسودة/ });
  await expect(missing.getByText('المحافظة')).toBeVisible();
  await page.getByRole('button', { name: 'حفظ كمسودة' }).click();

  // 3. A numbered draft that says what it lacks.
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(
    new RegExp(`^${merchant.storeCode}-\\d{4}-0001$`),
  );
  const number = (await heading.textContent()) ?? '';
  await expect(page.getByText('مسودة').first()).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'ناقص لإكمال الطلب' }),
  ).toBeVisible();

  // 4. Completed later: the same number, now awaiting confirmation.
  await page.getByRole('link', { name: 'تعديل' }).click();
  await page.getByLabel('المحافظة').selectOption('Alexandria');
  await page.getByLabel('المنطقة').fill('سموحة');
  await page.getByLabel('الشارع').fill('3 شارع فوزي معاذ');
  await page.getByRole('button', { name: 'حفظ الطلب' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(number);
  await expect(page.getByText('بانتظار التأكيد').first()).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'ناقص لإكمال الطلب' }),
  ).toHaveCount(0);

  // 5. Found in the list by the phone in another form.
  await page.goto('/orders');
  await page.getByRole('searchbox').fill('+20 115 555 6666');
  await expect(page.getByRole('link', { name: number })).toBeVisible();
});
