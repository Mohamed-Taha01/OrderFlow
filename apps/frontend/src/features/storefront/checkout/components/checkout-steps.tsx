import { CheckIcon } from 'lucide-react'
import { Fragment } from 'react'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Locale } from '@/stores/ui-store'
import type { CheckoutMessages } from '../messages'

/** Where the customer is: cart, details, confirmation. Read only; the pages carry the links. */
export function CheckoutSteps({ current, locale, t }: { current: 0 | 1 | 2; locale: Locale; t: CheckoutMessages }) {
  const steps = [t.steps.cart, t.steps.details, t.steps.done]
  return (
    <nav aria-label={t.steps.label}>
      <ol className="flex items-center gap-2 text-sm sm:gap-3">
        {steps.map((label, index) => (
          <Fragment key={label}>
            <li className="flex items-center gap-2" aria-current={index === current ? 'step' : undefined}>
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                  index < current && 'bg-primary text-primary-foreground',
                  index === current && 'bg-primary text-primary-foreground ring-4 ring-primary/15',
                  index > current && 'bg-muted text-muted-foreground',
                )}
              >
                {index < current ? <CheckIcon className="size-3.5" aria-hidden /> : formatNumber(index + 1, locale)}
              </span>
              <span className={index === current ? 'font-medium text-foreground' : 'text-muted-foreground'}>{label}</span>
            </li>
            {index < steps.length - 1 ? (
              <li aria-hidden className={cn('h-px w-6 sm:w-12', index < current ? 'bg-primary' : 'bg-border')} />
            ) : null}
          </Fragment>
        ))}
      </ol>
    </nav>
  )
}
