import { Injectable } from '@nestjs/common';
import type { Mailable, MailContent, MailRenderContext } from '@nestjs/mail';
import { mailLayout, mailLocale, mailText } from '../../../infrastructure/mail/mail-layout';

export interface EmailConfirmationData {
  url: string;
  expiresAt: Date;
}

const copy = {
  ar: {
    subject: 'أكد بريدك الإلكتروني في OrderFlow',
    title: 'أكد بريدك الإلكتروني',
    body: 'اضغط الزر لتأكيد بريدك، ثم أنشئ متجرك.',
    expiry: 'الرابط صالح لمدة 24 ساعة ويُستخدم مرة واحدة.',
    action: 'تأكيد البريد',
    footer: 'إن لم تسجل في OrderFlow فتجاهل هذه الرسالة.',
  },
  en: {
    subject: 'Confirm your email for OrderFlow',
    title: 'Confirm your email',
    body: 'Press the button to confirm your email, then create your store.',
    expiry: 'The link works once, for 24 hours.',
    action: 'Confirm email',
    footer: 'If you did not sign up for OrderFlow, ignore this message.',
  },
} as const;

/** Sent at registration and on resend (decision E-13). */
@Injectable()
export class EmailConfirmationMail implements Mailable<EmailConfirmationData> {
  render(data: EmailConfirmationData, context: MailRenderContext): MailContent {
    const t = copy[mailLocale(context.locale)];
    const content = {
      title: t.title,
      paragraphs: [t.body, t.expiry],
      action: { label: t.action, url: data.url },
      footer: t.footer,
    };
    return {
      subject: t.subject,
      html: mailLayout({ locale: mailLocale(context.locale), ...content }),
      text: mailText(content),
    };
  }
}
