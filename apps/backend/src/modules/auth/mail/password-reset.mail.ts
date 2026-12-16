import { Injectable } from '@nestjs/common';
import type { Mailable, MailContent, MailRenderContext } from '@nestjs/mail';
import { mailLayout, mailLocale, mailText } from '../../../infrastructure/mail/mail-layout';

export interface PasswordResetData {
  url: string;
  expiresAt: Date;
}

const copy = {
  ar: {
    subject: 'إعادة تعيين كلمة المرور في OrderFlow',
    title: 'إعادة تعيين كلمة المرور',
    body: 'طلب أحدهم كلمة مرور جديدة لحسابك. اضغط الزر لاختيار كلمة مرور جديدة.',
    expiry: 'الرابط صالح لمدة ساعة ويُستخدم مرة واحدة، وسيُسجَّل خروجك من كل الأجهزة.',
    action: 'اختيار كلمة مرور جديدة',
    footer: 'إن لم تطلب ذلك فتجاهل هذه الرسالة، وكلمة مرورك الحالية تبقى كما هي.',
  },
  en: {
    subject: 'Reset your OrderFlow password',
    title: 'Reset your password',
    body: 'Someone asked for a new password for your account. Press the button to choose one.',
    expiry: 'The link works once, for one hour, and signs you out on every device.',
    action: 'Choose a new password',
    footer: 'If you did not ask for this, ignore this message. Your password stays as it is.',
  },
} as const;

/** Sent by "forgot password" (FR-003). */
@Injectable()
export class PasswordResetMail implements Mailable<PasswordResetData> {
  render(data: PasswordResetData, context: MailRenderContext): MailContent {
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
