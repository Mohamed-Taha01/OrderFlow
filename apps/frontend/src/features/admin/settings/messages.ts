import type { Locale } from '@/stores/ui-store'

/** specs/011-daily-dashboard: the store settings screen (`settings.manage`). */
const copy = {
  ar: {
    title: 'الإعدادات',
    description: 'رسوم الشحن، وتنبيه المخزون المنخفض، وقاعدة المراجعة في متجرك.',
    notAllowed: 'تعديل الإعدادات يحتاج صلاحية إدارة الإعدادات. اطلبها من صاحب المتجر.',
    shipping: {
      title: 'الشحن',
      fee: 'رسوم الشحن الثابتة (ج.م)',
      feeHint: 'تُضاف لكل طلب جديد. الطلبات الموجودة تحتفظ بالرسوم التي أُنشئت بها. اكتب 0 للشحن المجاني.',
    },
    stock: {
      title: 'المخزون',
      threshold: 'حد المخزون المنخفض',
      thresholdHint: 'الصنف الذي يصل المتاح منه لهذا الرقم أو أقل يظهر في عداد المخزون المنخفض، ويظهر في المتجر «باقي N فقط».',
    },
    review: {
      title: 'المراجعة',
      differentReviewer: 'المراجع يجب أن يكون شخصًا غير من جهّز الطلب',
      differentReviewerHint: 'عند التفعيل يُرفض أن يراجع من يجهّز الطلب الآن، حتى لو كانت لديه صلاحية المراجعة.',
    },
    save: 'حفظ',
    saving: 'جار الحفظ',
    saved: 'تم حفظ الإعدادات',
    saveFailed: 'تعذر حفظ الإعدادات. حاول مرة أخرى.',
    errors: {
      money_negative: 'الرسوم لا تكون سالبة',
      money_invalid: 'اكتب المبلغ بالأرقام، مثل 50 أو 49.50',
      money_too_many_decimals: 'رقمان بعد العلامة العشرية على الأكثر',
      threshold_invalid: 'اكتب رقمًا صحيحًا من 0 إلى 1000',
      invalid: 'قيمة غير صالحة',
      no_change: 'لا يوجد تغيير للحفظ',
    } as Record<string, string>,
  },
  en: {
    title: 'Settings',
    description: "Your store's shipping fee, low-stock warning, and review rule.",
    notAllowed: 'Changing settings needs the manage-settings permission. Ask the store owner.',
    shipping: {
      title: 'Shipping',
      fee: 'Flat shipping fee (EGP)',
      feeHint: 'Added to every new order. Existing orders keep the fee they were created with. Enter 0 for free delivery.',
    },
    stock: {
      title: 'Stock',
      threshold: 'Low-stock threshold',
      thresholdHint: 'A variant with this many available or fewer appears in the low-stock counter, and the storefront shows "only N left".',
    },
    review: {
      title: 'Review',
      differentReviewer: 'The reviewer must be someone other than the preparer',
      differentReviewerHint: "When on, the person preparing an order cannot review it, even with the review permission.",
    },
    save: 'Save',
    saving: 'Saving',
    saved: 'Settings saved',
    saveFailed: 'The settings could not be saved. Try again.',
    errors: {
      money_negative: 'The fee cannot be negative',
      money_invalid: 'Type the amount in digits, like 50 or 49.50',
      money_too_many_decimals: 'Two decimals at most',
      threshold_invalid: 'Type a whole number from 0 to 1000',
      invalid: 'Invalid value',
      no_change: 'Nothing to save',
    } as Record<string, string>,
  },
} satisfies Record<Locale, unknown>

export function settingsMessages(locale: Locale) {
  return copy[locale]
}
