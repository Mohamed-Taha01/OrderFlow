import { z } from 'zod';

/**
 * Egypt's 27 governorates (specs/005-storefront-checkout research.md R9).
 * The order stores `key`, the English name, whatever the customer's
 * language, so staff read one value. Screens show `ar` or `en`.
 */
export interface Governorate {
  key: string;
  ar: string;
  en: string;
}

export const EGYPT_GOVERNORATES: readonly Governorate[] = [
  { key: 'Cairo', ar: 'القاهرة', en: 'Cairo' },
  { key: 'Giza', ar: 'الجيزة', en: 'Giza' },
  { key: 'Alexandria', ar: 'الإسكندرية', en: 'Alexandria' },
  { key: 'Qalyubia', ar: 'القليوبية', en: 'Qalyubia' },
  { key: 'Sharqia', ar: 'الشرقية', en: 'Sharqia' },
  { key: 'Dakahlia', ar: 'الدقهلية', en: 'Dakahlia' },
  { key: 'Gharbia', ar: 'الغربية', en: 'Gharbia' },
  { key: 'Monufia', ar: 'المنوفية', en: 'Monufia' },
  { key: 'Beheira', ar: 'البحيرة', en: 'Beheira' },
  { key: 'Kafr El Sheikh', ar: 'كفر الشيخ', en: 'Kafr El Sheikh' },
  { key: 'Damietta', ar: 'دمياط', en: 'Damietta' },
  { key: 'Port Said', ar: 'بورسعيد', en: 'Port Said' },
  { key: 'Ismailia', ar: 'الإسماعيلية', en: 'Ismailia' },
  { key: 'Suez', ar: 'السويس', en: 'Suez' },
  { key: 'Faiyum', ar: 'الفيوم', en: 'Faiyum' },
  { key: 'Beni Suef', ar: 'بني سويف', en: 'Beni Suef' },
  { key: 'Minya', ar: 'المنيا', en: 'Minya' },
  { key: 'Asyut', ar: 'أسيوط', en: 'Asyut' },
  { key: 'Sohag', ar: 'سوهاج', en: 'Sohag' },
  { key: 'Qena', ar: 'قنا', en: 'Qena' },
  { key: 'Luxor', ar: 'الأقصر', en: 'Luxor' },
  { key: 'Aswan', ar: 'أسوان', en: 'Aswan' },
  { key: 'Red Sea', ar: 'البحر الأحمر', en: 'Red Sea' },
  { key: 'New Valley', ar: 'الوادي الجديد', en: 'New Valley' },
  { key: 'Matrouh', ar: 'مطروح', en: 'Matrouh' },
  { key: 'North Sinai', ar: 'شمال سيناء', en: 'North Sinai' },
  { key: 'South Sinai', ar: 'جنوب سيناء', en: 'South Sinai' },
];

const KEYS = new Set(EGYPT_GOVERNORATES.map((g) => g.key));

/** A governorate key; anything else fails with `invalid_governorate`. */
export const governorateSchema = z
  .string({ message: 'required' })
  .trim()
  .min(1, { message: 'required' })
  .refine((key) => KEYS.has(key), { message: 'invalid_governorate' });

/** The governorate's name in the locale, or null for an unknown key. */
export function governorateName(key: string, locale: 'ar' | 'en'): string | null {
  const found = EGYPT_GOVERNORATES.find((g) => g.key === key);
  return found ? found[locale] : null;
}
