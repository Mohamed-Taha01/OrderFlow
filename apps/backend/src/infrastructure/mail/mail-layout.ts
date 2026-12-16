import { html, type SafeHtml } from '@nestjs/mail';

export type MailLocale = 'ar' | 'en';

export function mailLocale(locale: string | undefined): MailLocale {
  return locale === 'en' ? 'en' : 'ar';
}

/**
 * The frame of every OrderFlow mail: direction from the locale (Arabic right
 * to left by default), one call-to-action button, and the raw link below it
 * for clients that strip buttons. Values are escaped by `html`.
 */
export function mailLayout(input: {
  locale: MailLocale;
  title: string;
  paragraphs: readonly string[];
  action: { label: string; url: string };
  footer: string;
}): SafeHtml {
  const dir = input.locale === 'ar' ? 'rtl' : 'ltr';
  return html`<!doctype html>
<html lang="${input.locale}" dir="${dir}">
  <body style="margin:0;padding:24px;background:#f6f6f6;font-family:Tahoma,Arial,sans-serif;">
    <div dir="${dir}" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;text-align:start;">
      <h1 style="font-size:20px;margin:0 0 16px;">${input.title}</h1>
      ${input.paragraphs.map((text) => html`<p style="font-size:15px;line-height:1.6;margin:0 0 12px;">${text}</p>`)}
      <p style="margin:24px 0;">
        <a href="${input.action.url}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;">${input.action.label}</a>
      </p>
      <p style="font-size:12px;color:#6b7280;word-break:break-all;">${input.action.url}</p>
      <p style="font-size:12px;color:#6b7280;margin-top:24px;">${input.footer}</p>
    </div>
  </body>
</html>`;
}

/** The plain-text part, for clients that do not show HTML. */
export function mailText(input: {
  title: string;
  paragraphs: readonly string[];
  action: { url: string };
  footer: string;
}): string {
  return [input.title, '', ...input.paragraphs, '', input.action.url, '', input.footer].join('\n');
}
