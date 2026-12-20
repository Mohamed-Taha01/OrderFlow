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
  },
} as const

export function storeMessages(locale: Locale) {
  return copy[locale]
}
