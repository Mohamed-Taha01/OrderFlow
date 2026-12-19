import type { DepositStatus, LineStatus, PreparationOutcome } from '@orderflow/shared';
import { codeMessage } from '@/lib/error-messages';
import type { Locale } from '@/stores/ui-store';

/**
 * Text of the ready list and preparation screens
 * (specs/008-ready-list-picking). Error codes from contracts/http-api.md are
 * under `codes`; `fulfillmentCodeMessage` falls back to the app-wide table.
 */

type ByKey<K extends string> = Record<K, string>;

const ar = {
  nav: { ready: 'قائمة الجاهز' },
  common: {
    previous: 'السابق',
    next: 'التالي',
    page: (page: number, pages: number) => `صفحة ${page} من ${pages}`,
    retry: 'إعادة المحاولة',
    cancel: 'إلغاء',
    pieces: (n: string) => `${n} قطعة`,
  },
  ready: {
    title: 'قائمة الجاهز',
    intro: 'الطلبات المؤكدة والمحجوزة، الأقدم أولًا. ابدأ طلبًا واحدًا وجهّزه سطرًا سطرًا.',
    empty: 'لا توجد طلبات جاهزة للتجهيز الآن.',
    columns: {
      number: 'رقم الطلب',
      customer: 'العميل',
      lines: 'البنود',
      pieces: 'القطع',
      deposit: 'العربون',
      waiting: 'جاهز منذ',
    },
    noName: 'بدون اسم',
    start: 'ابدأ التجهيز',
    starting: 'جار البدء',
    count: (n: number) => (n === 1 ? 'طلب واحد' : `${n} طلب`),
  },
  deposit: {
    NotRequested: 'بدون عربون',
    AwaitingTransfer: 'بانتظار العربون',
    Received: 'العربون مستلم',
  } satisfies ByKey<DepositStatus>,
  preparation: {
    title: (number: string) => `تجهيز الطلب ${number}`,
    back: 'رجوع إلى قائمة الجاهز',
    orderLink: 'تفاصيل الطلب',
    preparer: 'المجهِّز الحالي',
    since: 'منذ',
    notStarted: 'لم يبدأ تجهيز هذا الطلب بعد.',
    start: 'ابدأ التجهيز',
    takeOver: 'استلام التجهيز',
    takeOverConfirm: (email: string) => `سيصبح التجهيز باسمك بدلًا من ${email}. ما تم تجهيزه يبقى كما هو.`,
    confirm: 'تأكيد',
    lines: 'البنود',
    quantity: 'الكمية',
    lineStatus: 'الحالة',
    lastPick: 'آخر تجهيز',
    pickedOf: (picked: string, expected: string) => `${picked} من ${expected}`,
    by: (email: string) => `بواسطة ${email}`,
    discrepancy: 'فرق مخزون مفتوح',
    expected: 'المتوقع',
    actual: 'الموجود',
    reason: 'السبب',
    notPreparer: 'شخص آخر يجهّز هذا الطلب. استلم التجهيز لتكمل.',
    closed: 'لا يمكن تجهيز هذا الطلب في حالته الحالية.',
  },
  pick: {
    quantity: 'الكمية الموجودة على الرف',
    reason: 'سبب النقص',
    reasonHint: 'الكمية أقل من المطلوب: سيُعلَّق السطر ويُفتح فرق مخزون.',
    save: 'تسجيل التجهيز',
    saving: 'جار التسجيل',
  },
  lineStatuses: {
    Open: 'مفتوح',
    Held: 'معلّق',
    Shipped: 'شُحن',
    Cancelled: 'محذوف',
  } satisfies ByKey<LineStatus>,
  picking: { Picked: 'تم التجهيز', Short: 'ناقص' },
  outcomes: {
    started: 'بدأ التجهيز.',
    taken_over: 'أصبح التجهيز باسمك.',
    picked: 'تم تسجيل التجهيز.',
    held: 'سُجّل النقص وعُلّق السطر.',
  } satisfies ByKey<PreparationOutcome>,
  codes: {
    order_not_found: 'الطلب غير موجود',
    line_not_found: 'هذا السطر ليس في الطلب',
    order_not_ready: 'هذا الطلب ليس جاهزًا للتجهيز',
    preparation_already_started: 'بدأ تجهيز هذا الطلب بالفعل',
    order_not_in_fulfillment: 'هذا الطلب ليس قيد التجهيز',
    already_current_preparer: 'أنت تجهّز هذا الطلب بالفعل',
    not_current_preparer: 'شخص آخر يجهّز هذا الطلب. استلم التجهيز أولًا',
    line_not_open: 'هذا السطر غير مفتوح للتجهيز',
    line_already_picked: 'تم تجهيز هذا السطر بالفعل',
    above_quantity: 'الكمية أكبر من المطلوب في السطر',
    invalid: 'أدخل عددًا صحيحًا من 0',
    too_long: 'النص أطول من 200 حرف',
    permission_denied: 'ليست لديك صلاحية التجهيز',
  },
};

type Messages = typeof ar;

const en: Messages = {
  nav: { ready: 'Ready list' },
  common: {
    previous: 'Previous',
    next: 'Next',
    page: (page: number, pages: number) => `Page ${page} of ${pages}`,
    retry: 'Retry',
    cancel: 'Cancel',
    pieces: (n: string) => `${n} pcs`,
  },
  ready: {
    title: 'Ready list',
    intro: 'Confirmed and reserved orders, oldest first. Start one order and prepare it line by line.',
    empty: 'No order is ready for preparation now.',
    columns: {
      number: 'Order',
      customer: 'Customer',
      lines: 'Lines',
      pieces: 'Pieces',
      deposit: 'Deposit',
      waiting: 'Ready since',
    },
    noName: 'No name',
    start: 'Start preparing',
    starting: 'Starting',
    count: (n: number) => (n === 1 ? '1 order' : `${n} orders`),
  },
  deposit: {
    NotRequested: 'No deposit',
    AwaitingTransfer: 'Awaiting deposit',
    Received: 'Deposit received',
  },
  preparation: {
    title: (number: string) => `Preparing order ${number}`,
    back: 'Back to the ready list',
    orderLink: 'Order details',
    preparer: 'Current preparer',
    since: 'Since',
    notStarted: 'Preparation of this order has not started.',
    start: 'Start preparing',
    takeOver: 'Take over',
    takeOverConfirm: (email: string) =>
      `Preparation moves to you from ${email}. What was already picked stays as it is.`,
    confirm: 'Confirm',
    lines: 'Lines',
    quantity: 'Quantity',
    lineStatus: 'Status',
    lastPick: 'Last pick',
    pickedOf: (picked: string, expected: string) => `${picked} of ${expected}`,
    by: (email: string) => `by ${email}`,
    discrepancy: 'Open stock discrepancy',
    expected: 'Expected',
    actual: 'Found',
    reason: 'Reason',
    notPreparer: 'Someone else is preparing this order. Take it over to continue.',
    closed: 'This order cannot be prepared in its current state.',
  },
  pick: {
    quantity: 'Quantity on the shelf',
    reason: 'Reason for the shortage',
    reasonHint: 'Below the line quantity: the line will be held and a stock discrepancy opened.',
    save: 'Record pick',
    saving: 'Recording',
  },
  lineStatuses: {
    Open: 'Open',
    Held: 'Held',
    Shipped: 'Shipped',
    Cancelled: 'Removed',
  },
  picking: { Picked: 'Picked', Short: 'Short' },
  outcomes: {
    started: 'Preparation started.',
    taken_over: 'You are now preparing this order.',
    picked: 'Pick recorded.',
    held: 'Shortage recorded and the line is held.',
  },
  codes: {
    order_not_found: 'Order not found',
    line_not_found: 'This line is not on the order',
    order_not_ready: 'This order is not ready for preparation',
    preparation_already_started: 'Preparation of this order has already started',
    order_not_in_fulfillment: 'This order is not being prepared',
    already_current_preparer: 'You are already preparing this order',
    not_current_preparer: 'Someone else is preparing this order. Take it over first',
    line_not_open: 'This line is not open for picking',
    line_already_picked: 'This line is already picked',
    above_quantity: 'More than the line quantity',
    invalid: 'Enter a whole number from 0',
    too_long: 'Use at most 200 characters',
    permission_denied: 'You do not have the preparation permission',
  },
};

const copy: Record<Locale, Messages> = { ar, en };

export function fulfillmentMessages(locale: Locale): Messages {
  return copy[locale];
}

export function fulfillmentCodeMessage(locale: Locale, code: string | undefined): string {
  const own = copy[locale].codes as Record<string, string>;
  return (code && own[code]) || codeMessage(locale, code);
}
