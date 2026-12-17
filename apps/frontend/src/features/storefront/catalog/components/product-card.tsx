import type { StorefrontProductCard } from '@orderflow/shared'
import { ImageIcon } from 'lucide-react'
import { Link } from 'react-router'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/**
 * One product in the grid (FR-013): photo, name, price, and a sold-out mark.
 * A product with stock carries no stock label here; per-pair stock is on its
 * page (clarification).
 */
export function ProductCard({ product }: { product: StorefrontProductCard }) {
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  return (
    <Link
      to={`p/${product.id}`}
      className="group flex w-full flex-col gap-3 rounded-2xl border bg-card p-2 shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-muted">
        {product.imageUrl ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            loading="lazy"
            className={cn(
              'size-full object-cover transition-transform duration-500 ease-out group-hover:scale-105',
              product.soldOut && 'opacity-50 grayscale',
            )}
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground/60">
            <ImageIcon className="size-10" strokeWidth={1.25} aria-label={t.noPhoto} />
          </div>
        )}
        {product.soldOut ? (
          <span className="absolute top-2.5 start-2.5 rounded-full bg-foreground/85 px-2.5 py-1 text-xs font-medium text-background backdrop-blur-sm">
            {t.soldOut}
          </span>
        ) : null}
      </div>
      <div className="grid flex-1 content-between gap-1.5 px-1.5 pb-1.5">
        <h3 className="line-clamp-2 text-sm leading-snug font-medium break-words text-foreground/90 group-hover:text-foreground sm:text-base">
          {product.name}
        </h3>
        <p className={cn('text-sm font-semibold sm:text-base', product.soldOut && 'text-muted-foreground')}>
          {product.priceFrom ? (
            <span className="me-1 text-xs font-normal text-muted-foreground sm:text-sm">{t.priceFrom}</span>
          ) : null}
          {formatMoney(product.price, locale)}
        </p>
      </div>
    </Link>
  )
}
