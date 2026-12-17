import { storefrontQuerySchema, type StorefrontQuery } from '@orderflow/shared'
import { SearchXIcon } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { useUiStore } from '@/stores/ui-store'
import { useStorefrontCategories, useStorefrontProducts } from './api'
import { CategoryNav } from './components/category-nav'
import { Pager } from './components/pager'
import { ProductCard } from './components/product-card'
import { SearchBox } from './components/search-box'
import { ComingSoon, LoadError, Notice } from './components/status-views'
import { catalogMessages } from './messages'

/** The address's page, category, and search; anything malformed is dropped (research.md R13). */
function readQuery(params: URLSearchParams): StorefrontQuery {
  return storefrontQuerySchema.parse({
    page: params.get('page') ?? undefined,
    category: params.get('category') ?? undefined,
    q: params.get('q') ?? undefined,
  })
}

const GRID = 'grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4'

function GridSkeleton() {
  return (
    <ul className={GRID} aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="grid gap-3">
          <div className="aspect-[3/4] animate-pulse rounded-2xl bg-muted" />
          <div className="grid gap-2 px-0.5">
            <div className="h-4 w-3/4 animate-pulse rounded-full bg-muted" />
            <div className="h-4 w-1/3 animate-pulse rounded-full bg-muted" />
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * The store's products (US1), narrowed by category or search (US3). Everything
 * shown comes from the API; the address holds the page, category, and search.
 */
export function HomePage({ slug }: { slug: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = catalogMessages(locale)
  const [params, setParams] = useSearchParams()
  const query = readQuery(params)
  const products = useStorefrontProducts(slug, query)
  const categories = useStorefrontCategories(slug)

  function update(next: Partial<StorefrontQuery>) {
    const merged = { ...query, page: 1, ...next }
    const search = new URLSearchParams()
    if (merged.page > 1) search.set('page', String(merged.page))
    if (merged.category) search.set('category', merged.category)
    if (merged.q) search.set('q', merged.q)
    setParams(search)
    window.scrollTo?.({ top: 0 })
  }

  const filtered = Boolean(query.category || query.q)
  const page = products.data
  // A store with nothing for sale shows only its "coming soon" message.
  const empty = page !== undefined && page.total === 0 && !filtered
  const categoryName = categories.data?.find((category) => category.id === query.category)?.name
  const title = query.q ? t.resultsFor(query.q) : (categoryName ?? t.allProducts)

  if (empty) return <ComingSoon />

  return (
    <div className="grid gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{title}</h1>
          <p className="h-5 text-sm text-muted-foreground" aria-live="polite">
            {page ? t.count(page.total, formatNumber(page.total, locale)) : null}
          </p>
        </div>
        <SearchBox key={query.q ?? ''} value={query.q} onSearch={(q) => update({ q })} />
      </div>
      {categories.data ? (
        <CategoryNav
          categories={categories.data}
          active={query.category}
          onSelect={(category) => update({ category })}
        />
      ) : null}

      {products.isPending ? (
        <GridSkeleton />
      ) : products.isError ? (
        <LoadError error={products.error} onRetry={() => void products.refetch()} />
      ) : page && page.items.length > 0 ? (
        <>
          <ul className={GRID}>
            {page.items.map((product) => (
              <li key={product.id} className="flex">
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
          <div className="pt-4">
            <Pager page={page.page} pageSize={page.pageSize} total={page.total} onPage={(p) => update({ ...query, page: p })} />
          </div>
        </>
      ) : page && page.total > 0 ? (
        <Notice level={2} icon={<SearchXIcon aria-hidden />} title={t.emptyPage}>
          <Button type="button" variant="outline" onClick={() => update({ ...query, page: 1 })}>
            {t.firstPage}
          </Button>
        </Notice>
      ) : (
        <Notice level={2} icon={<SearchXIcon aria-hidden />} title={t.noMatch} hint={t.noMatchHint}>
          <Button type="button" variant="outline" onClick={() => update({ category: undefined, q: undefined })}>
            {t.showAll}
          </Button>
        </Notice>
      )}
    </div>
  )
}
