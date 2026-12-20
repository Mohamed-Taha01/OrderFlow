import { BanknoteIcon, PhoneCallIcon, TruckIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CatalogMessages } from '../messages'

/**
 * What every order here gets: cash on delivery, delivery to any governorate,
 * and a call before shipping (plan.md: COD only, the store confirms by phone).
 * `chips` sits on the home banner; `list` under the product's add to cart.
 */
export function StorePerks({ t, variant }: { t: CatalogMessages; variant: 'chips' | 'list' }) {
  const perks = [
    { icon: BanknoteIcon, title: t.perks.cod, hint: t.perks.codHint },
    { icon: TruckIcon, title: t.perks.delivery, hint: t.perks.deliveryHint },
    { icon: PhoneCallIcon, title: t.perks.confirm, hint: t.perks.confirmHint },
  ]
  if (variant === 'chips') {
    return (
      <ul
        aria-label={t.perks.label}
        className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {perks.map(({ icon: Icon, title }) => (
          <li
            key={title}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-primary-foreground/15 px-3 py-1.5 text-xs font-medium whitespace-nowrap backdrop-blur-sm sm:text-sm"
          >
            <Icon className="size-4" aria-hidden />
            {title}
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul aria-label={t.perks.label} className="grid divide-y rounded-2xl border bg-card">
      {perks.map(({ icon: Icon, title, hint }) => (
        <li key={title} className={cn('flex items-center gap-3 px-4 py-3')}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary-text">
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
