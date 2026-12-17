import type { StorefrontProduct, StorefrontStock } from '@orderflow/shared'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { directionFor, useUiStore, type Locale } from '@/stores/ui-store'
import { useStorefrontCategories, useStorefrontProduct } from './api'
import { type Choice, chosenVariant, effectiveChoice } from './choice'
import { OptionPicker } from './components/option-picker'
import { PhotoGallery } from './components/photo-gallery'
import { LoadError, ProductNotFound } from './components/status-views'
import { catalogMessages, type CatalogMessages } from './messages'

/** Before a full choice: the one price, or the lowest marked as a starting price. Display only; the API set every price. */
function displayPrice(product: StorefrontProduct, locale: Locale, t: CatalogMessages): string {
  const prices = [...new Set(product.variants.map((variant) => variant.price))]
  const lowest = prices.reduce((min, price) => (Number(price) < Number(min) ? price : min), prices[0])
  const money = formatMoney(lowest, locale)
  return prices.length > 1 ? `${t.priceFrom} ${money}` : money
}

function StockLine({ stock, locale, t }: { stock: StorefrontStock; locale: Locale; t: CatalogMessages }) {
  const text =
    stock.state === 'in_stock' ? t.inStock : stock.state === 'low' ? t.left(formatNumber(stock.left, locale)) : t.outOfStock
  return (
    <p
      className={cn(
        'inline-flex w-fit items-center gap-2 rounded-full px-3 py-1 text-sm font-medium',
        stock.state === 'in_stock' && 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
        stock.state === 'low' && 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
        stock.state === 'sold_out' && 'bg-muted text-muted-foreground',
      )}
      aria-live="polite"
    >
      <span
        className={cn(
          'size-2 rounded-full',
          stock.state === 'in_stock' && 'bg-emerald-500',
          stock.state === 'low' && 'animate-pulse bg-amber-500',
          stock.state === 'sold_out' && 'bg-muted-foreground/60',
        )}
        aria-hidden
      />
      <span>{text}</span>
    </p>
  )
}

/** Home, the product's category when it is listed, then the product. */
function Breadcrumb({
  home,
  category,
  name,
  t,
  rtl,
}: {
  home: string
  category?: { id: string; name: string }
  name: string
  t: CatalogMessages
  rtl: boolean
}) {
  const Separator = rtl ? ChevronLeftIcon : ChevronRightIcon
  const link = 'shrink-0 transition-colors hover:text-foreground'
  return (
    <nav aria-label={t.breadcrumb} className="text-sm text-muted-foreground">
      <ol className="flex min-w-0 items-center gap-1.5">
        <li className="shrink-0">
          <Link to={home} className={link}>
            {t.home}
          </Link>
        </li>
        {category ? (
          <li className="flex shrink-0 items-center gap-1.5">
            <Separator className="size-3.5" aria-hidden />
            <Link to={`${home}?category=${category.id}`} className={link}>
              {category.name}
            </Link>
          </li>
        ) : null}
        <li className="flex min-w-0 items-center gap-1.5">
          <Separator className="size-3.5 shrink-0" aria-hidden />
          <span aria-current="page" className="truncate text-foreground">
            {name}
          </span>
        </li>
      </ol>
    </nav>
  )
}

function ProductSkeleton() {
  return (
    <div className="grid gap-8 md:grid-cols-2 lg:gap-12" aria-busy="true">
      <div className="aspect-[3/4] animate-pulse rounded-2xl bg-muted" />
      <div className="grid content-start gap-4">
        <div className="h-8 w-2/3 animate-pulse rounded-full bg-muted" />
        <div className="h-7 w-1/3 animate-pulse rounded-full bg-muted" />
        <div className="mt-4 h-11 w-full animate-pulse rounded-xl bg-muted" />
        <div className="h-11 w-3/4 animate-pulse rounded-xl bg-muted" />
      </div>
    </div>
  )
}

/**
 * One product (US2): photos that follow the chosen color, the sizes and
 * colors on sale, and the chosen pair's price and stock label. The choice is
 * in the address, so a shared link opens the same pair. No cart until week 5.
 */
export function ProductPage({ slug, storeName, home }: { slug: string; storeName?: string; home: string }) {
  const { productId = '' } = useParams()
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  const [params, setParams] = useSearchParams()
  const product = useStorefrontProduct(slug, productId)
  const categories = useStorefrontCategories(slug)

  const name = product.data?.name
  useEffect(() => {
    if (name) document.title = storeName ? `${name} · ${storeName}` : name
  }, [name, storeName])

  if (product.isPending) return <ProductSkeleton />
  if (product.isError) return <LoadError error={product.error} onRetry={() => void product.refetch()} />
  if (!product.data) return <ProductNotFound home={home} />

  const data = product.data
  const choice = effectiveChoice(data, {
    size: params.get('size') ?? undefined,
    color: params.get('color') ?? undefined,
  })
  const variant = chosenVariant(data, choice)

  function choose(next: Choice) {
    const search = new URLSearchParams()
    if (next.color) search.set('color', next.color)
    if (next.size) search.set('size', next.size)
    setParams(search, { replace: true })
  }

  const prompt =
    data.sizes.length > 0 && !choice.size && data.colors.length > 0 && !choice.color
      ? t.choose
      : data.sizes.length > 0 && !choice.size
        ? t.chooseSize
        : t.chooseColor
  const rtl = directionFor(locale) === 'rtl'
  const category = categories.data?.find((item) => item.id === data.categoryId)

  return (
    <article className="grid gap-6">
      <Breadcrumb home={home} category={category} name={data.name} t={t} rtl={rtl} />
      <div className="grid items-start gap-8 md:grid-cols-2 lg:gap-12">
        <PhotoGallery key={choice.color ?? ''} images={data.images} color={choice.color} name={data.name} />
        <div className="grid content-start gap-6 md:sticky md:top-24">
          <div className="grid gap-3">
            <h1 className="text-2xl leading-tight font-semibold tracking-tight break-words sm:text-3xl">{data.name}</h1>
            <p className="text-2xl font-bold tracking-tight" data-testid="price">
              {variant ? formatMoney(variant.price, locale) : displayPrice(data, locale, t)}
            </p>
            {variant ? (
              <StockLine stock={variant.stock} locale={locale} t={t} />
            ) : data.soldOut ? (
              <StockLine stock={{ state: 'sold_out' }} locale={locale} t={t} />
            ) : (
              <p className="text-sm text-muted-foreground">{prompt}</p>
            )}
          </div>
          {data.sizes.length > 0 || data.colors.length > 0 ? (
            <div className="border-t pt-6">
              <OptionPicker product={data} choice={choice} onChange={choose} />
            </div>
          ) : null}
          {data.description ? (
            <section className="grid gap-2 border-t pt-6">
              <h2 className="text-sm font-semibold">{t.description}</h2>
              <p className="text-sm leading-7 whitespace-pre-line text-muted-foreground">{data.description}</p>
            </section>
          ) : null}
        </div>
      </div>
    </article>
  )
}
