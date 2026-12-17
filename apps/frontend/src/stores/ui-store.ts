import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Locale = 'ar' | 'en'

type UiState = {
  /** The language on screen now. */
  locale: Locale
  /** The admin's choice: switches the screen and is remembered for the admin. */
  setLocale: (locale: Locale) => void
  /** The admin's remembered language. */
  adminLocale: Locale
  /**
   * The language a customer chose on each storefront, by slug
   * (specs/004-storefront research.md R10). Locally every store and the
   * admin share one origin, so the storefront never touches the admin's
   * choice, and one store's choice never changes another's.
   */
  storefrontLocale: Record<string, Locale>
  /** A customer's choice on a storefront: switches the screen and is remembered for that store. */
  setStorefrontLocale: (slug: string, locale: Locale) => void
  /** Shows a language without remembering it (a storefront opening in its default). */
  showLocale: (locale: Locale) => void
}

type Persisted = { adminLocale?: Locale; storefrontLocale?: Record<string, Locale>; locale?: Locale }

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      locale: 'ar',
      adminLocale: 'ar',
      setLocale: (locale) => set({ locale, adminLocale: locale }),
      storefrontLocale: {},
      setStorefrontLocale: (slug, locale) =>
        set((state) => ({ locale, storefrontLocale: { ...state.storefrontLocale, [slug]: locale } })),
      showLocale: (locale) => set({ locale }),
    }),
    {
      name: 'orderflow-ui',
      partialize: (state) => ({ adminLocale: state.adminLocale, storefrontLocale: state.storefrontLocale }),
      // A page opens in the admin's language; a storefront then switches to its own.
      // Before week 4 only `locale` was stored: it was the admin's.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Persisted
        const adminLocale = saved.adminLocale ?? saved.locale ?? current.adminLocale
        return { ...current, adminLocale, locale: adminLocale, storefrontLocale: saved.storefrontLocale ?? {} }
      },
    },
  ),
)

export function directionFor(locale: Locale): 'rtl' | 'ltr' {
  return locale === 'ar' ? 'rtl' : 'ltr'
}

/** The language a storefront opens in: the customer's choice for that store, else the store's own. */
export function storefrontLocaleFor(slug: string, storeDefault: Locale): Locale {
  return useUiStore.getState().storefrontLocale[slug] ?? storeDefault
}
