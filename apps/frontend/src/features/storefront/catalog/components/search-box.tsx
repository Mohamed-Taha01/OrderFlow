import { STOREFRONT_SEARCH_MAX } from '@orderflow/shared'
import { SearchIcon, XIcon } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/**
 * Search by product name (FR-015). Submitting writes `q` to the address;
 * clearing removes it. Keyed by `value` where it is used, so the field follows the address.
 */
export function SearchBox({ value, onSearch }: { value?: string; onSearch: (q: string | undefined) => void }) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  const [text, setText] = useState(value ?? '')

  function submit(event: FormEvent) {
    event.preventDefault()
    onSearch(text.trim() || undefined)
  }

  return (
    <form role="search" onSubmit={submit} className="flex w-full items-center gap-2 sm:max-w-sm">
      <div className="relative flex-1">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label={t.searchLabel}
          placeholder={t.searchPlaceholder}
          maxLength={STOREFRONT_SEARCH_MAX}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="h-10 rounded-full bg-muted/50 ps-10 pe-10 [&::-webkit-search-cancel-button]:hidden"
        />
        {value ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.clearSearch}
            onClick={() => onSearch(undefined)}
            className="absolute top-1/2 end-1 size-8 -translate-y-1/2 rounded-full"
          >
            <XIcon aria-hidden />
          </Button>
        ) : null}
      </div>
      <Button type="submit" className="h-10 rounded-full px-5">
        {t.search}
      </Button>
    </form>
  )
}
