import { slugSchema } from '@orderflow/shared'

export type Address =
  | { surface: 'admin' }
  | {
      surface: 'storefront'
      slug: string
      /** Where the storefront's routes start: `/` on a subdomain, `/s/{slug}` locally. */
      basePath: string
    }

const ADMIN_HOSTS = new Set(['app', 'www'])
const LOCAL_PATH = /^\/s\/([^/]+)(?:\/|$)/

/**
 * Which surface this address shows (research.md R8, plan.md §11.3):
 * `{slug}.{platformDomain}` is a storefront in production, `/s/{slug}` is one
 * in local development, and anything else is the admin. The slug only picks
 * the store to display. It never grants anything (FR-026).
 */
export function resolveAddress(location: URL, platformDomain: string): Address {
  const host = location.hostname.toLowerCase()
  const domain = platformDomain.toLowerCase()

  if (host.endsWith(`.${domain}`)) {
    const sub = host.slice(0, -(domain.length + 1))
    if (!ADMIN_HOSTS.has(sub) && slugSchema.safeParse(sub).success) {
      return { surface: 'storefront', slug: sub, basePath: '/' }
    }
    return { surface: 'admin' }
  }

  const local = LOCAL_PATH.exec(location.pathname)
  if (local && slugSchema.safeParse(local[1]).success) {
    return { surface: 'storefront', slug: local[1], basePath: `/s/${local[1]}` }
  }
  return { surface: 'admin' }
}

export function currentAddress(): Address {
  const domain = import.meta.env.VITE_PLATFORM_DOMAIN || 'localhost'
  return resolveAddress(new URL(window.location.href), domain)
}

/** How a store's address reads to people: `runx.orderflow.com`, or `/s/runx` locally. */
export function storefrontAddress(slug: string): string {
  const domain = import.meta.env.VITE_PLATFORM_DOMAIN || 'localhost'
  return domain === 'localhost' ? `${window.location.host}/s/${slug}` : `${slug}.${domain}`
}

/**
 * A page under the storefront's base path: `storePath('/', 'cart')` is
 * `/cart`, `storePath('/s/runx', 'cart')` is `/s/runx/cart`. Shared by the
 * layout, the catalog, and the checkout, which may not import each other.
 */
export function storePath(home: string, page: string): string {
  return `${home === '/' ? '' : home.replace(/\/$/, '')}/${page}`
}
