import type { StorefrontImage } from '@orderflow/shared'
import { ImageIcon } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { photosFor } from '../choice'
import { catalogMessages } from '../messages'

/** Remount it (a `key`) to go back to the first photo. */
export function PhotoGallery({ images, color, name }: { images: StorefrontImage[]; color?: string; name: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  const shown = useMemo(() => photosFor(images, color), [images, color])
  const [index, setIndex] = useState(0)
  const touchStart = useRef<number | null>(null)

  if (shown.length === 0) {
    return (
      <div className="flex aspect-[4/5] items-center justify-center rounded-3xl bg-muted text-muted-foreground/60 ring-1 ring-foreground/5">
        <ImageIcon className="size-12" strokeWidth={1.25} aria-label={t.noPhoto} />
      </div>
    )
  }

  const current = shown[Math.min(index, shown.length - 1)]
  const step = (delta: number) => setIndex((i) => (i + delta + shown.length) % shown.length)

  return (
    <div className="flex flex-col gap-3 md:flex-row-reverse md:items-start">
      <div
        className="relative -mx-4 aspect-[4/5] w-[calc(100%+2rem)] overflow-hidden bg-muted sm:-mx-6 sm:w-[calc(100%+3rem)] md:mx-0 md:w-full md:flex-1 md:rounded-3xl md:ring-1 md:ring-foreground/5"
        onTouchStart={(event) => (touchStart.current = event.touches[0]?.clientX ?? null)}
        onTouchEnd={(event) => {
          const start = touchStart.current
          const end = event.changedTouches[0]?.clientX
          touchStart.current = null
          if (start === null || end === undefined || Math.abs(end - start) < 40) return
          // A swipe moves along the reading direction.
          const rtl = document.documentElement.dir === 'rtl'
          step((end < start) !== rtl ? 1 : -1)
        }}
      >
        <img src={current.url} alt={name} className="size-full object-cover" />
        {shown.length > 1 ? (
          <span
            className="absolute bottom-3 end-3 rounded-full bg-background/80 px-2.5 py-1 text-xs font-medium tabular-nums backdrop-blur-sm"
            aria-hidden
          >
            {formatNumber(Math.min(index, shown.length - 1) + 1, locale)} / {formatNumber(shown.length, locale)}
          </span>
        ) : null}
      </div>
      {shown.length > 1 ? (
        <ul aria-label={t.photos} className="flex gap-2 overflow-x-auto [scrollbar-width:none] md:max-h-[36rem] md:flex-col md:overflow-y-auto">
          {shown.map((image, i) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                aria-label={t.photo(i + 1)}
                aria-current={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  'block size-16 overflow-hidden rounded-xl border-2 transition-opacity focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:size-20',
                  i === index ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100',
                )}
              >
                <img src={image.url} alt="" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
