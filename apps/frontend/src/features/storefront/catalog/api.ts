import { useQuery } from '@tanstack/react-query'
import type {
  Page,
  StorefrontCategory,
  StorefrontProduct,
  StorefrontProductCard,
  StorefrontQuery,
} from '@orderflow/shared'
import { api, ApiError } from '@/lib/api'

/**
 * The storefront's reads (specs/004-storefront contracts/http-api.md). Stock
 * shows as it is at each page load, so nothing is kept fresh in the cache
 * (research.md R11).
 */

const base = (slug: string) => `/public/stores/${encodeURIComponent(slug)}`

export const storefrontKeys = {
  all: (slug: string) => ['storefront', slug] as const,
  categories: (slug: string) => ['storefront', slug, 'categories'] as const,
  products: (slug: string, query: StorefrontQuery) => ['storefront', slug, 'products', query] as const,
  product: (slug: string, id: string) => ['storefront', slug, 'product', id] as const,
}

function productsPath(slug: string, { page, category, q }: StorefrontQuery): string {
  const params = new URLSearchParams()
  if (page > 1) params.set('page', String(page))
  if (category) params.set('category', category)
  if (q) params.set('q', q)
  const search = params.toString()
  return `${base(slug)}/products${search ? `?${search}` : ''}`
}

export function useStorefrontProducts(slug: string, query: StorefrontQuery) {
  return useQuery({
    queryKey: storefrontKeys.products(slug, query),
    queryFn: ({ signal }) => api.get<Page<StorefrontProductCard>>(productsPath(slug, query), signal),
    staleTime: 0,
  })
}

export function useStorefrontCategories(slug: string) {
  return useQuery({
    queryKey: storefrontKeys.categories(slug),
    queryFn: ({ signal }) => api.get<StorefrontCategory[]>(`${base(slug)}/categories`, signal),
    staleTime: 0,
  })
}

/** `null` when the product is not for sale in this store (404 `product_not_found`). */
export function useStorefrontProduct(slug: string, id: string) {
  return useQuery({
    queryKey: storefrontKeys.product(slug, id),
    queryFn: async ({ signal }) => {
      try {
        return await api.get<StorefrontProduct>(`${base(slug)}/products/${encodeURIComponent(id)}`, signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    staleTime: 0,
  })
}
