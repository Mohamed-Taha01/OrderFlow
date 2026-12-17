import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { directionFor, useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/** Previous and next, with "page N of M"; the page lives in the address (FR-016). */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}) {
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  // "Previous" points back along the reading direction.
  const rtl = directionFor(locale) === 'rtl'
  const Back = rtl ? ChevronRightIcon : ChevronLeftIcon
  const Forward = rtl ? ChevronLeftIcon : ChevronRightIcon
  return (
    <nav aria-label={t.pages} className="flex items-center justify-center gap-3">
      <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <Back aria-hidden />
        {t.previous}
      </Button>
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {t.pageOf(formatNumber(Math.min(page, pages), locale), formatNumber(pages, locale))}
      </span>
      <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t.next}
        <Forward aria-hidden />
      </Button>
    </nav>
  )
}
