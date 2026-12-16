import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect } from '@playwright/test';

/** Where the API's file transport writes mail when MAIL_URL is empty. */
const MAIL_DIR = resolve(__dirname, '../../apps/backend/var/mail');

/** Undoes quoted-printable: soft line breaks, then `=XX` bytes. */
function decodeQuotedPrintable(text: string): string {
  const joined = text.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    const hex = joined[i] === '=' ? joined.slice(i + 1, i + 3) : '';
    if (/^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(...Buffer.from(joined[i], 'utf8'));
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

async function newestMailTo(email: string): Promise<string | null> {
  let names: string[];
  try {
    names = await readdir(MAIL_DIR);
  } catch {
    return null;
  }
  // File names start with an ISO timestamp, so the newest sorts last.
  for (const name of names.filter((n) => n.endsWith('.eml')).sort().reverse()) {
    const raw = await readFile(join(MAIL_DIR, name), 'utf8');
    const to = /^To:\s*(.+)$/im.exec(raw)?.[1] ?? '';
    if (to.toLowerCase().includes(email.toLowerCase())) return decodeQuotedPrintable(raw);
  }
  return null;
}

/**
 * The newest link to `path` mailed to `email`, made relative so the test
 * opens it on its own baseURL. Waits for the mail, which is sent after the
 * response.
 */
export async function mailedLink(email: string, path: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const mail = await newestMailTo(email);
        const match = mail ? new RegExp(`https?://[^\\s"'<>]*${path}\\?token=[\\w-]+`).exec(mail) : null;
        link = match?.[0];
        return link;
      },
      { message: `a mail to ${email} with a ${path} link`, timeout: 10_000 },
    )
    .toBeTruthy();
  const url = new URL(link!);
  return `${url.pathname}${url.search}`;
}
