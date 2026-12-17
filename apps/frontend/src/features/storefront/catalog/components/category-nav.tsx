import type { StorefrontCategory } from '@orderflow/shared'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/** "All products" and the store's listed categories (FR-007), scrolling sideways on a phone. */
export function CategoryNav({
  categories,
  active,
  onSelect,
}: {
  categories: StorefrontCategory[]
  active?: string
  onSelect: (id: string | undefined) => void
}) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  if (categories.length === 0) return null
  const item = (id: string | undefined, label: string) => {
    const current = active === id
    return (
      <li key={id ?? 'all'} className="shrink-0">
        <button
          type="button"
          aria-pressed={current}
          onClick={() => onSelect(id)}
          className={cn(
            'h-9 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            current
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-background text-foreground/80 hover:border-foreground/30 hover:text-foreground',
          )}
        >
          {label}
        </button>
      </li>
    )
  }
  return (
    <nav
      aria-label={t.categories}
      className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 [&::-webkit-scrollbar]:hidden"
    >
      <ul className="flex gap-2 py-1">
        {item(undefined, t.allProducts)}
        {categories.map((category) => item(category.id, category.name))}
      </ul>
    </nav>
  )
}
