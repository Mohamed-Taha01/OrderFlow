import { expect, test } from '@playwright/test';
import { ownClientAddress, PASSWORD, registerAndConfirm, uniqueMerchant } from './support/accounts';
import { mailedLink } from './support/mail';

/**
 * quickstart.md § 5: the owner adds an employee with a preset, the employee
 * accepts the mailed link in another browser and lands in the store with
 * those boxes (E-12, SC-001a); the screens work in English (SC-006); and the
 * store's address resolves to its storefront (US6).
 */
test('the owner invites an employee who joins from the email, in Arabic and English', async ({
  page,
  browser,
}) => {
  const merchant = uniqueMerchant();
  await registerAndConfirm(page, merchant.email);
  await page.getByLabel('اسم المتجر').fill('متجر الفريق');
  await page.getByLabel('رابط المتجر').fill(merchant.slug);
  await page.getByLabel('رمز المتجر').fill(merchant.storeCode);
  await page.getByRole('button', { name: 'إنشاء المتجر' }).click();
  await expect(page.getByRole('heading', { name: 'متجر الفريق' })).toBeVisible();

  await page.getByRole('link', { name: 'فريق العمل' }).click();
  await page.getByRole('button', { name: 'إضافة موظف' }).click();
  const staffEmail = `staff-${merchant.slug}@example.com`;
  await page.getByLabel('البريد الإلكتروني').fill(staffEmail);
  await page.getByLabel('ابدأ من نموذج').selectOption('moderator');
  await page.getByLabel('إلغاء الطلبات').click(); // untick one box after the preset
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expect(page.getByText('أضفنا الموظف وأرسلنا له رابط الدعوة.')).toBeVisible();
  await expect(page.getByText('بانتظار القبول')).toBeVisible();

  // SC-001a: from the invitation email to the store's admin.
  const started = Date.now();
  const staff = await (await browser.newContext()).newPage();
  await ownClientAddress(staff);
  await staff.goto(await mailedLink(staffEmail, '/accept-invitation'));
  await staff.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await staff.getByRole('button', { name: 'حفظ والدخول' }).click();
  await expect(staff.getByRole('heading', { name: 'متجر الفريق' })).toBeVisible();
  await expect(staff.getByText('موظف').first()).toBeVisible();
  // An employee has no team link.
  await expect(staff.getByRole('link', { name: 'فريق العمل' })).toHaveCount(0);
  test.info().annotations.push({
    type: 'SC-001a invitation to admin (automated)',
    description: `${Date.now() - started} ms`,
  });

  await page.reload();
  await expect(page.getByText('بانتظار القبول')).toHaveCount(0);

  // SC-006: English, left to right, same screens.
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible();
  await expect(page.getByText('Confirm orders, Record deposits', { exact: false })).toBeVisible();

  // US6: the store's address shows the store; an unknown one says so.
  // The storefront opens in the store's own language, whatever the admin chose
  // (specs/004 FR-020): Arabic, right to left, with no product yet.
  await page.goto(`/s/${merchant.slug}`);
  await expect(page.getByRole('link', { name: 'متجر الفريق' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'المنتجات تظهر هنا قريبًا.' })).toBeVisible();
  await page.goto('/s/no-such-store');
  await expect(page.getByRole('heading', { name: 'Store not found' })).toBeVisible();
});
