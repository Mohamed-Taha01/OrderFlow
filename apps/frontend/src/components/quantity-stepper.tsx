import { MinusIcon, PlusIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Locale } from '@/stores/ui-store'

/**
 * 1 to `max`. `max` is 10, or the number shown when the pair says "only N
 * left" (research.md R4): the browser never learns the stock above that.
 * `lg` matches a large button beside it.
 */
export function QuantityStepper({
  value,
  max,
  onChange,
  locale,
  labels,
  disabled = false,
  size = 'default',
}: {
  value: number
  max: number
  onChange: (next: number) => void
  locale: Locale
  labels: { quantity: string; increase: string; decrease: string }
  disabled?: boolean
  size?: 'default' | 'lg'
}) {
  const lg = size === 'lg'
  const button = lg ? 'size-10 rounded-[10px]' : undefined
  return (
    <div
      className={cn('inline-flex shrink-0 items-center border bg-background', lg ? 'h-11 rounded-xl p-0.5' : 'rounded-lg')}
      role="group" aria-label={labels.quantity}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={button}
        aria-label={labels.decrease}
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <MinusIcon aria-hidden />
      </Button>
      <output className={cn('text-center font-medium tabular-nums', lg ? 'min-w-10 text-base' : 'min-w-8 text-sm')} aria-live="polite">
        {formatNumber(value, locale)}
      </output>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={button}
        aria-label={labels.increase}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        <PlusIcon aria-hidden />
      </Button>
    </div>
  )
}
