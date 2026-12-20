import { storefrontQuerySchema, type StorefrontQuery } from '@orderflow/shared';
import { SearchXIcon } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useStorefrontCategories, useStorefrontProducts } from './api';
import { CategoryNav } from './components/category-nav';
import { Pager } from './components/pager';
import { ProductCard } from './components/product-card';
import { SearchBox } from './components/search-box';
import { StorePerks } from './components/store-perks';
import { ComingSoon, LoadError, Notice } from './components/status-views';
import { catalogMessages, type CatalogMessages } from './messages';

/** The address's page, category, and search; anything malformed is dropped (research.md R13). */
function readQuery(params: URLSearchParams): StorefrontQuery {
  return storefrontQuerySchema.parse({
    page: params.get('page') ?? undefined,
    category: params.get('category') ?? undefined,
    q: params.get('q') ?? undefined,
  });
}

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4';

function GridSkeleton() {
  return (
    <div aria-busy="true">
      <ul className={GRID} aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="grid gap-3">
            <div className="aspect-[4/5] animate-pulse rounded-2xl bg-muted" />
            <div className="grid gap-2 px-1.5">
              <div className="h-4 w-3/4 animate-pulse rounded-full bg-muted" />
              <div className="h-4 w-1/3 animate-pulse rounded-full bg-muted" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The store's welcome on its first page: its name in its colour, and what every order gets. */
function Hero({ storeName, t }: { storeName: string; t: CatalogMessages }) {
  return (
    <section className="relative isolate overflow-hidden rounded-3xl bg-primary px-5 py-7 text-primary-foreground shadow-sm sm:px-10 sm:py-14">
      <span
        className="absolute -top-24 -end-16 -z-10 size-72 rounded-full bg-primary-foreground/10"
        aria-hidden
      />
      <span
        className="absolute -bottom-28 end-1/3 -z-10 size-56 rounded-full bg-primary-foreground/5"
        aria-hidden
      />
      <div className="grid max-w-2xl gap-2 sm:gap-3">
        <p className="text-xs font-medium opacity-80 sm:text-sm">{t.welcome}</p>
        <h1 className="text-2xl leading-tight font-bold tracking-tight break-words sm:text-4xl">
          {storeName}
        </h1>
        <p className="text-sm leading-relaxed opacity-90 sm:text-lg">
          {t.heroHint}
        </p>
        <div className="mt-2 sm:mt-3">
          <StorePerks t={t} variant="chips" />
        </div>
      </div>
    </section>
  );
}

/**
 * The store's products (US1), narrowed by category or search (US3). Everything
 * shown comes from the API; the address holds the page, category, and search.
 */
export function HomePage({
  slug,
  storeName,
}: {
  slug: string;
  storeName?: string;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = catalogMessages(locale);
  const [params, setParams] = useSearchParams();
  const query = readQuery(params);
  const products = useStorefrontProducts(slug, query);
  const categories = useStorefrontCategories(slug);

  function update(next: Partial<StorefrontQuery>) {
    const merged = { ...query, page: 1, ...next };
    const search = new URLSearchParams();
    if (merged.page > 1) search.set('page', String(merged.page));
    if (merged.category) search.set('category', merged.category);
    if (merged.q) search.set('q', merged.q);
    setParams(search);
    window.scrollTo?.({ top: 0 });
  }

  const filtered = Boolean(query.category || query.q);
  const page = products.data;
  // A store with nothing for sale shows only its "coming soon" message.
  const empty = page !== undefined && page.total === 0 && !filtered;
  const categoryName = categories.data?.find(
    (category) => category.id === query.category,
  )?.name;
  const title = query.q
    ? t.resultsFor(query.q)
    : (categoryName ?? t.allProducts);

  if (empty) return <ComingSoon />;

  // The banner only on the plain first page; a search or category goes straight to the products.
  const hero = Boolean(storeName) && !filtered && query.page === 1;
  const Title = hero ? 'h2' : 'h1';

  return (
    <div className="grid gap-8">
      {hero && storeName ? <Hero storeName={storeName} t={t} /> : null}
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end sm:gap-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:grid sm:gap-1">
          <Title className="text-xl font-semibold tracking-tight break-words sm:text-3xl">
            {title}
          </Title>
          <p
            className="text-sm text-muted-foreground sm:h-5"
            aria-live="polite"
          >
            {page
              ? t.count(page.total, formatNumber(page.total, locale))
              : null}
          </p>
        </div>
        {/* On a phone, search and categories stay under the header while the grid scrolls. */}
        <div className="sticky top-14 z-10 -mx-4 grid gap-2 border-b bg-background/95 px-4 py-2 backdrop-blur-md sm:contents">
          <SearchBox
            key={query.q ?? ''}
            value={query.q}
            onSearch={(q) => update({ q })}
          />
          {categories.data && categories.data.length > 0 ? (
            <div className="sm:col-span-2">
              <CategoryNav
                categories={categories.data}
                active={query.category}
                onSelect={(category) => update({ category })}
              />
            </div>
          ) : null}
        </div>

        <div className="grid gap-5 sm:col-span-2">
          {products.isPending ? (
            <GridSkeleton />
          ) : products.isError ? (
            <LoadError
              error={products.error}
              onRetry={() => void products.refetch()}
            />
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
                <Pager
                  page={page.page}
                  pageSize={page.pageSize}
                  total={page.total}
                  onPage={(p) => update({ ...query, page: p })}
                />
              </div>
            </>
          ) : page && page.total > 0 ? (
            <Notice
              level={2}
              icon={<SearchXIcon aria-hidden />}
              title={t.emptyPage}
            >
              <Button
                type="button"
                variant="outline"
                onClick={() => update({ ...query, page: 1 })}
              >
                {t.firstPage}
              </Button>
            </Notice>
          ) : (
            <Notice
              level={2}
              icon={<SearchXIcon aria-hidden />}
              title={t.noMatch}
              hint={t.noMatchHint}
            >
              <Button
                type="button"
                variant="outline"
                onClick={() => update({ category: undefined, q: undefined })}
              >
                {t.showAll}
              </Button>
            </Notice>
          )}
        </div>
      </div>
    </div>
  );
}
