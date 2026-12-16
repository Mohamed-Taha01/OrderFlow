import { Injectable } from '@nestjs/common';
import type { Mailable, MailContent, MailRenderContext } from '@nestjs/mail';
import { mailLayout, mailLocale, mailText } from '../../../infrastructure/mail/mail-layout';

export interface MemberInvitationData {
  storeName: string;
  url: string;
  expiresAt: Date;
}

const copy = {
  ar: {
    subject: (store: string) => `دعوة للانضمام إلى ${store} على OrderFlow`,
    title: (store: string) => `انضم إلى ${store}`,
    body: (store: string) =>
      `أضافك مالك المتجر ${store} إلى فريق العمل. اضغط الزر لتأكيد بريدك واختيار كلمة مرور.`,
    expiry: 'الرابط صالح لمدة 72 ساعة ويُستخدم مرة واحدة. إن انتهت مدته فاطلب من مالك المتجر رابطًا جديدًا.',
    action: 'قبول الدعوة',
    footer: 'إن لم تكن تتوقع هذه الدعوة فتجاهل هذه الرسالة.',
  },
  en: {
    subject: (store: string) => `Join ${store} on OrderFlow`,
    title: (store: string) => `Join ${store}`,
    body: (store: string) =>
      `The owner of ${store} added you to their team. Press the button to confirm your email and choose a password.`,
    expiry: 'The link works once, for 72 hours. If it expires, ask the store owner for a new one.',
    action: 'Accept the invitation',
    footer: 'If you did not expect this invitation, ignore this message.',
  },
} as const;

/** Sent when the owner adds an employee or sends a new link (decision E-12, FR-018a). */
@Injectable()
export class MemberInvitationMail implements Mailable<MemberInvitationData> {
  render(data: MemberInvitationData, context: MailRenderContext): MailContent {
    const locale = mailLocale(context.locale);
    const t = copy[locale];
    const content = {
      title: t.title(data.storeName),
      paragraphs: [t.body(data.storeName), t.expiry],
      action: { label: t.action, url: data.url },
      footer: t.footer,
    };
    return {
      subject: t.subject(data.storeName),
      html: mailLayout({ locale, ...content }),
      text: mailText(content),
    };
  }
}
