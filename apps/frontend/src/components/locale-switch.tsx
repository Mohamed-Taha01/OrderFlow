import { LanguagesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { messages } from '@/lib/messages'
import { useUiStore, type Locale } from '@/stores/ui-store'

/**
 * Switches between Arabic (right to left) and English (left to right).
 * `onChange` replaces the plain switch, as on a storefront, which keeps the
 * choice per store.
 */
export function LocaleSwitch({ onChange }: { onChange?: (locale: Locale) => void } = {}) {
  const locale = useUiStore((state) => state.locale)
  const setLocale = useUiStore((state) => state.setLocale)
  const next: Locale = locale === 'ar' ? 'en' : 'ar'
  return (
    <Button type="button" variant="ghost" size="sm" onClick={() => (onChange ?? setLocale)(next)}>
      <LanguagesIcon aria-hidden />
      {messages(locale).language}
    </Button>
  )
}
