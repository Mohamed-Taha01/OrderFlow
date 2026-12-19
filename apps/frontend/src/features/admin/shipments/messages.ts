import type { LineStatus, ShipmentStatus, ShipmentStatusUpdate } from '@orderflow/shared';
import type { CourierRecordText } from '@/components/courier-record';
import { codeMessage } from '@/lib/error-messages';
import type { Locale } from '@/stores/ui-store';

/**
 * Text of the shipping page (specs/010-shipping-tracking research.md R14,
 * R16). Refusal codes are under `codes`; field codes of a 400 under
 * `fields`, keyed by field then code. `shippingCodeMessage` falls back to
 * the app-wide table.
 */

type ByKey<K extends string> = Record<K, string>;

const ar = {
  title: (number: string) => `شحن الطلب ${number}`,
  back: 'رجوع إلى الطلب',
  ready: 'جاهز للشحن',
  behind: 'يبقى في التجهيز',
  nothingReady: 'لا توجد بنود مغلّفة جاهزة للشحن الآن.',
  courier: 'شركة الشحن',
  courierHint: 'اكتب الاسم أو اختر من الشركات السابقة',
  trackingNumber: 'رقم التتبع (اختياري)',
  agreement: 'موافقة العميل على الشحن الجزئي',
  agreementHint: 'بنود ستبقى بعد هذه الشحنة. سجّل ما وافق عليه العميل.',
  handOver: 'تسليم لشركة الشحن',
  handingOver: 'جار التسليم',
  handedOver: 'سُلّمت الشحنة لشركة الشحن وخُصمت الكمية من المخزون.',
  shipments: 'الشحنات',
  noShipments: 'لم تخرج أي شحنة بعد.',
  print: 'طباعة',
  setStatus: {
    Delivered: 'تم التسليم للعميل',
    Failed: 'فشل التوصيل',
  } satisfies ByKey<ShipmentStatusUpdate>,
  confirmStatus: {
    Delivered: 'تأكيد التسليم؟ لا يمكن تغييره بعد ذلك.',
    Failed: 'تأكيد فشل التوصيل؟ لا يرجع المخزون تلقائيًا.',
  } satisfies ByKey<ShipmentStatusUpdate>,
  confirm: 'تأكيد',
  close: 'إغلاق',
  statusDone: {
    delivered: 'سُجّل التسليم.',
    failed: 'سُجّل فشل التوصيل.',
  },
  lineStatuses: {
    Open: 'في التجهيز',
    Held: 'معلّق',
    Shipped: 'شُحن',
    Cancelled: 'ملغي',
  } satisfies ByKey<LineStatus>,
  notReviewed: 'لم يُراجع',
  notPacked: 'لم يُغلّف',
  record: {
    recipient: 'المستلم',
    phone: 'الموبايل',
    governorate: 'المحافظة',
    area: 'المنطقة',
    street: 'الشارع',
    landmark: 'علامة مميزة',
    trackingNumber: 'رقم التتبع',
    handedOver: 'سلّمها',
    statusUpdated: 'حدّث الحالة',
    agreement: 'موافقة العميل',
    cancellationRequested: 'مطلوب إلغاؤها',
    lines: 'البنود',
    none: '—',
  } satisfies CourierRecordText,
  statuses: {
    HandedOver: 'مع شركة الشحن',
    Delivered: 'تم التسليم',
    Failed: 'فشل التوصيل',
  } satisfies ByKey<ShipmentStatus>,
  stale: 'تغيّر الطلب منذ فتحته. هذه هي النسخة الحالية، راجعها ثم حاول مرة أخرى.',
  retry: 'إعادة المحاولة',
  fields: {
    courier: { required: 'اكتب اسم شركة الشحن', too_long: 'طويل جدًا' },
    lines: {
      invalid: 'اختر بندًا واحدًا على الأقل',
      quantity_mismatch: 'البند يُشحن بكامل كميته',
    },
    customerAgreementNote: {
      required: 'بنود ستبقى بعد هذه الشحنة: سجّل موافقة العميل',
      not_needed: 'كل البنود الباقية ستخرج، لا حاجة لموافقة',
      too_long: 'طويل جدًا',
    },
    trackingNumber: { too_long: 'طويل جدًا' },
  } as Record<string, Record<string, string>>,
  codes: {
    order_not_found: 'الطلب غير موجود',
    line_not_found: 'بند لم يعد على الطلب',
    shipment_not_found: 'الشحنة غير موجودة',
    order_not_in_fulfillment: 'الطلب ليس في التجهيز',
    line_not_open: 'بند لم يعد جاهزًا للشحن',
    line_not_reviewed: 'راجع البند قبل شحنه',
    line_not_packed: 'غلّف البند قبل شحنه',
    reservation_missing: 'البند بلا حجز مخزون',
    shipment_status_not_allowed: 'لا يمكن نقل الشحنة إلى هذه الحالة',
    order_stale: 'تغيّر الطلب منذ فتحته',
  } as Record<string, string>,
};

type ShippingMessages = typeof ar;

const en: ShippingMessages = {
  title: (number: string) => `Ship order ${number}`,
  back: 'Back to the order',
  ready: 'Ready to ship',
  behind: 'Stays in preparation',
  nothingReady: 'No packed line is ready to ship now.',
  courier: 'Courier',
  courierHint: 'Type a name or pick one used before',
  trackingNumber: 'Tracking number (optional)',
  agreement: 'Customer agreement to a partial shipment',
  agreementHint: 'Lines stay behind after this shipment. Record what the customer agreed to.',
  handOver: 'Hand to the courier',
  handingOver: 'Handing over',
  handedOver: 'The shipment left with the courier and its stock was deducted.',
  shipments: 'Shipments',
  noShipments: 'No shipment has left yet.',
  print: 'Print',
  setStatus: { Delivered: 'Delivered', Failed: 'Delivery failed' },
  confirmStatus: {
    Delivered: 'Record the delivery? It cannot be changed afterwards.',
    Failed: 'Record the failed delivery? Stock does not come back on its own.',
  },
  confirm: 'Confirm',
  close: 'Close',
  statusDone: { delivered: 'Delivery recorded.', failed: 'Failed delivery recorded.' },
  lineStatuses: { Open: 'In preparation', Held: 'Held', Shipped: 'Shipped', Cancelled: 'Cancelled' },
  notReviewed: 'Not reviewed',
  notPacked: 'Not packed',
  record: {
    recipient: 'Recipient',
    phone: 'Mobile',
    governorate: 'Governorate',
    area: 'Area',
    street: 'Street',
    landmark: 'Landmark',
    trackingNumber: 'Tracking number',
    handedOver: 'Handed over by',
    statusUpdated: 'Status by',
    agreement: 'Customer agreement',
    cancellationRequested: 'Cancellation requested',
    lines: 'Lines',
    none: '—',
  },
  statuses: { HandedOver: 'With the courier', Delivered: 'Delivered', Failed: 'Delivery failed' },
  stale: 'The order changed since you opened it. This is the current version: check it, then try again.',
  retry: 'Try again',
  fields: {
    courier: { required: 'Name the courier', too_long: 'Too long' },
    lines: { invalid: 'Choose at least one line', quantity_mismatch: 'A line ships with its full quantity' },
    customerAgreementNote: {
      required: 'Lines stay behind: record the customer’s agreement',
      not_needed: 'Every remaining line leaves: no agreement is needed',
      too_long: 'Too long',
    },
    trackingNumber: { too_long: 'Too long' },
  },
  codes: {
    order_not_found: 'Order not found',
    line_not_found: 'A line is no longer on the order',
    shipment_not_found: 'Shipment not found',
    order_not_in_fulfillment: 'The order is not being prepared',
    line_not_open: 'A line is no longer ready to ship',
    line_not_reviewed: 'Review the line before it ships',
    line_not_packed: 'Pack the line before it ships',
    reservation_missing: 'A line has no stock reservation',
    shipment_status_not_allowed: 'The shipment cannot move to that status',
    order_stale: 'The order changed since you opened it',
  },
};

const copy = { ar, en } satisfies Record<Locale, ShippingMessages>;

export function shippingMessages(locale: Locale): ShippingMessages {
  return copy[locale];
}

export function shippingCodeMessage(locale: Locale, code: string | undefined): string {
  return (code && copy[locale].codes[code]) || codeMessage(locale, code);
}

/** The text of a field code, or the app-wide text of the code itself. */
export function shippingFieldMessage(locale: Locale, field: string, code: string | undefined): string {
  return (code && copy[locale].fields[field]?.[code]) || codeMessage(locale, code);
}
