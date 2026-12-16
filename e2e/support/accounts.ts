import { randomBytes } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { mailedLink } from './mail';

export const PASSWORD = 'a-long-password-for-tests';

/** A fresh email, slug and store code for each run, so runs never collide. */
export function uniqueMerchant() {
  const id = randomBytes(4).toString('hex');
  const letters = Array.from(randomBytes(4), (b) => String.fromCharCode(65 + (b % 26))).join('');
  return { email: `owner-${id}@example.com`, slug: `store-${id}`, storeCode: letters };
}

/**
 * Gives a browser context its own client address. The API trusts
 * X-Forwarded-For from loopback (the Vite proxy), so the 5-per-minute limits
 * on register and sign-in apply per test, not to the whole run.
 */
export async function ownClientAddress(page: Page) {
  const [a, b, c] = randomBytes(3);
  await page.context().setExtraHTTPHeaders({ 'X-Forwarded-For': `10.${a}.${b}.${c}` });
}

/** Registers in the browser (Arabic screens) and opens the emailed confirmation link. */
export async function registerAndConfirm(page: Page, email: string) {
  await ownClientAddress(page);
  await page.goto('/register');
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await expect(page).toHaveURL(/\/verify-email$/);

  await page.goto(await mailedLink(email, '/verify-email'));
  await page.getByRole('button', { name: /متابعة/ }).click();
  await expect(page).toHaveURL(/\/create-store$/);
}
