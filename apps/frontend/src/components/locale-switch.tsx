import { LanguagesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { messages } from '@/lib/messages'
import { useUiStore } from '@/stores/ui-store'

/** Switches between Arabic (right to left) and English (left to right). */
export function LocaleSwitch() {
  const locale = useUiStore((state) => state.locale)
  const setLocale = useUiStore((state) => state.setLocale)
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
    >
      <LanguagesIcon aria-hidden />
      {messages(locale).language}
    </Button>
  )
}
