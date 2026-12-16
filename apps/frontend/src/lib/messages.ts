import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    title: 'OrderFlow',
    tagline: 'تشغيل الطلبات والمخزون من مكان واحد',
    language: 'English',
    apiChecking: 'جار التحقق من الخدمة',
    apiUp: 'الخدمة متصلة',
    apiDown: 'الخدمة غير متصلة',
    signOut: 'تسجيل الخروج',
    loading: 'جار التحميل',
    loadFailed: 'تعذر تحميل الصفحة',
    retry: 'إعادة المحاولة',
    owner: 'المالك',
    member: 'موظف',
    home: 'الرئيسية',
    showPassword: 'إظهار كلمة المرور',
    hidePassword: 'إخفاء كلمة المرور',
    navigation: 'التنقل',
    brand: {
      headline: 'كل طلب في مكانه، وكل قطعة محسوبة',
      points: [
        'تأكيد الطلبات وحجز المخزون بلا بيع زائد',
        'صلاحيات محددة لكل موظف في فريقك',
        'متجر إلكتروني على رابط باسم علامتك',
      ],
    },
  },
  en: {
    title: 'OrderFlow',
    tagline: 'Orders and inventory in one place',
    language: 'العربية',
    apiChecking: 'Checking the service',
    apiUp: 'Service connected',
    apiDown: 'Service unavailable',
    signOut: 'Sign out',
    loading: 'Loading',
    loadFailed: 'The page could not be loaded',
    retry: 'Try again',
    owner: 'Owner',
    member: 'Staff',
    home: 'Home',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    navigation: 'Navigation',
    brand: {
      headline: 'Every order in its place, every unit counted',
      points: [
        'Confirm orders and reserve stock without overselling',
        'Precise permissions for each person on your team',
        'A storefront at an address with your brand',
      ],
    },
  },
} as const

export function messages(locale: Locale) {
  return copy[locale]
}
