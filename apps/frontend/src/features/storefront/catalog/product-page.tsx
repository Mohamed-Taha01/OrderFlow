import { LINE_MAX_QUANTITY, type StorefrontProduct, type StorefrontStock, type StorefrontVariant } from '@orderflow/shared'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, InfoIcon, ShoppingBagIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Button } from '@/components/ui/button'
import { useBottomBarSpace } from '@/lib/bottom-bar'
import { formatMoney, formatNumber } from '@/lib/format'
import { storePath } from '@/lib/store-address'
import { cn } from '@/lib/utils'
import { useCartStore } from '@/stores/cart-store'
import { directionFor, useUiStore, type Locale } from '@/stores/ui-store'
import { useStorefrontCategories, useStorefrontProduct } from './api'
import { type Choice, chosenVariant, effectiveChoice } from './choice'
import { OptionPicker } from './components/option-picker'
import { PhotoGallery } from './components/photo-gallery'
import { StorePerks } from './components/store-perks'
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

/**
 * The quantity and "add to cart" for the chosen in-stock pair
 * (specs/005-storefront-checkout US1). Up to 10, or the shown number when
 * the pair says "only N left": the exact stock above it is never known here.
 * The cart keeps ids and quantities only. Keyed by the pair, so choosing
 * another starts again at 1.
 */
function AddToCart({
  slug,
  home,
  productId,
  variant,
  locale,
  t,
}: {
  slug: string
  home: string
  productId: string
  variant: StorefrontVariant
  locale: Locale
  t: CatalogMessages
}) {
  const add = useCartStore((state) => state.add)
  const [quantity, setQuantity] = useState(1)
  const [result, setResult] = useState<'added' | 'full' | null>(null)
  const max = variant.stock.state === 'low' ? Math.min(variant.stock.left, LINE_MAX_QUANTITY) : LINE_MAX_QUANTITY
  const soldOut = variant.stock.state === 'sold_out'

  // On a phone the bar is fixed at the bottom; the page makes room for it.
  useBottomBarSpace(!soldOut, 'md')

  if (soldOut) return null

  return (
    <div
      className="grid gap-3 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:gap-2 max-md:border-t max-md:bg-background/95 max-md:px-4 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.18)] max-md:backdrop-blur-md"
      data-testid="buy-bar"
    >
      <div className="flex items-center gap-3 max-md:gap-2">
        <div className="grid shrink-0 md:hidden" aria-hidden>
          <span className="text-lg leading-tight font-bold text-primary-text tabular-nums">{formatMoney(variant.price, locale)}</span>
        </div>
        <QuantityStepper value={Math.min(quantity, max)} max={max} onChange={setQuantity} locale={locale} labels={t} size="lg" />
        <Button
          type="button"
          size="lg"
          className="h-11 min-w-0 flex-1 text-base"
          onClick={() => setResult(add(slug, { variantId: variant.id, productId, quantity: Math.min(quantity, max) }) ? 'added' : 'full')}
        >
          <ShoppingBagIcon aria-hidden />
          {t.addToCart}
        </Button>
      </div>
      {result === 'added' ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 max-md:order-first max-md:py-2 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
          role="status"
        >
          <span className="flex items-center gap-2">
            <CheckIcon className="size-4" aria-hidden />
            {t.added}
          </span>
          <Link to={storePath(home, 'cart')} className="font-semibold underline-offset-4 hover:underline">
            {t.viewCart}
          </Link>
        </div>
      ) : result === 'full' ? (
        <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive max-md:order-first max-md:py-2" role="status">
          {t.cartFull}
        </p>
      ) : null}
    </div>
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
 * in the address, so a shared link opens the same pair. An in-stock pair can
 * be added to the cart (specs/005-storefront-checkout).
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
          <div className="grid gap-4">
            {category ? (
              <Link
                to={`${home}?category=${category.id}`}
                className="w-fit text-xs font-semibold tracking-wide text-primary-text uppercase hover:underline"
              >
                {category.name}
              </Link>
            ) : null}
            <h1 className="text-3xl leading-tight font-bold tracking-tight break-words sm:text-4xl">{data.name}</h1>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-2xl font-bold tracking-tight text-primary-text sm:text-3xl" data-testid="price">
                {variant ? formatMoney(variant.price, locale) : displayPrice(data, locale, t)}
              </p>
              {variant ? (
                <StockLine stock={variant.stock} locale={locale} t={t} />
              ) : data.soldOut ? (
                <StockLine stock={{ state: 'sold_out' }} locale={locale} t={t} />
              ) : null}
            </div>
          </div>
          {data.sizes.length > 0 || data.colors.length > 0 ? (
            <div className="grid gap-5 rounded-2xl border bg-card p-5 shadow-xs">
              <OptionPicker product={data} choice={choice} onChange={choose} />
              {!variant && !data.soldOut ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <InfoIcon className="size-4 shrink-0" aria-hidden />
                  {prompt}
                </p>
              ) : null}
              {variant ? (
                <div className="max-md:contents md:border-t md:pt-5">
                  <AddToCart key={variant.id} slug={slug} home={home} productId={data.id} variant={variant} locale={locale} t={t} />
                </div>
              ) : null}
            </div>
          ) : variant ? (
            <AddToCart key={variant.id} slug={slug} home={home} productId={data.id} variant={variant} locale={locale} t={t} />
          ) : null}
          {data.soldOut ? null : <StorePerks t={t} variant="list" />}
          {data.description ? (
            <section className="grid gap-2">
              <h2 className="text-base font-semibold">{t.description}</h2>
              <p className="text-sm leading-7 whitespace-pre-line text-muted-foreground">{data.description}</p>
            </section>
          ) : null}
        </div>
      </div>
    </article>
  )
}
