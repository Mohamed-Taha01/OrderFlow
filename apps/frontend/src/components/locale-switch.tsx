import { LanguagesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { messages } from '@/lib/messages'
import { useUiStore, type Locale } from '@/stores/ui-store'

/**
 * Switches between Arabic (right to left) and English (left to right).
 * `onChange` replaces the plain switch, as on a storefront, which keeps the
 * choice per store. `short` shows "EN" or "ع" on a phone, keeping the
 * full name for screen readers.
 */
export function LocaleSwitch({
  onChange,
  className,
  short = false,
}: { onChange?: (locale: Locale) => void; className?: string; short?: boolean } = {}) {
  const locale = useUiStore((state) => state.locale)
  const setLocale = useUiStore((state) => state.setLocale)
  const next: Locale = locale === 'ar' ? 'en' : 'ar'
  return (
    <Button type="button" variant="ghost" size="sm" className={className} onClick={() => (onChange ?? setLocale)(next)}>
      <LanguagesIcon className={short ? 'max-sm:hidden' : undefined} aria-hidden />
      {short ? (
        <>
          <span className="font-semibold sm:hidden" aria-hidden>
            {next === 'en' ? 'EN' : 'ع'}
          </span>
          <span className="max-sm:sr-only">{messages(locale).language}</span>
        </>
      ) : (
        messages(locale).language
      )}
    </Button>
  )
}
