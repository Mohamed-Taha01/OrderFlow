import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    create: {
      title: 'أنشئ متجرك',
      description: 'يمكنك تغيير الاسم والإعدادات لاحقًا. رمز المتجر لا يتغير.',
      name: 'اسم المتجر',
      slug: 'رابط المتجر',
      slugHint: 'سيكون متجرك على',
      storeCode: 'رمز المتجر',
      storeCodeHint: '4 حروف إنجليزية تظهر في أرقام الطلبات، مثل RUNX-2612-0042. لا يتغير بعد الإنشاء.',
      submit: 'إنشاء المتجر',
      alreadyHasStore: 'لديك متجر بالفعل',
    },
    home: {
      title: 'متجرك',
      address: 'عنوان المتجر',
      code: 'رمز المتجر',
      role: 'دورك',
      next: 'أضف منتجاتك ومخزونك الافتتاحي لتبدأ استقبال الطلبات.',
      welcome: 'أهلًا بك في لوحة تحكم متجرك',
      open: 'فتح المتجر',
      copy: 'نسخ الرابط',
      copied: 'تم النسخ',
      codeHint: 'يظهر في بداية كل رقم طلب',
      ownerHint: 'كل الصلاحيات، وإدارة الفريق',
      memberHint: 'حسب الصلاحيات التي حددها المالك',
      nextTitle: 'الخطوة التالية',
    },
  },
  en: {
    create: {
      title: 'Create your store',
      description: 'You can change the name and settings later. The store code never changes.',
      name: 'Store name',
      slug: 'Store address',
      slugHint: 'Your store will be at',
      storeCode: 'Store code',
      storeCodeHint: '4 English letters shown in order numbers, like RUNX-2612-0042. It never changes.',
      submit: 'Create store',
      alreadyHasStore: 'You already have a store',
    },
    home: {
      title: 'Your store',
      address: 'Store address',
      code: 'Store code',
      role: 'Your role',
      next: 'Add your products and opening stock to start taking orders.',
      welcome: 'Welcome to your store admin',
      open: 'Open store',
      copy: 'Copy address',
      copied: 'Copied',
      codeHint: 'Starts every order number',
      ownerHint: 'Every permission, and the team',
      memberHint: 'The permissions the owner gave you',
      nextTitle: 'Next step',
    },
  },
} as const

export function storeMessages(locale: Locale) {
  return copy[locale]
}
