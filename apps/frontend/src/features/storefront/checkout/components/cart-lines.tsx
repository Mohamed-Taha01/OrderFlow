import { LINE_MAX_QUANTITY, type CartQuoteLine } from '@orderflow/shared'
import { ImageOffIcon, Trash2Icon } from 'lucide-react'
import { Link } from 'react-router'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Button } from '@/components/ui/button'
import { formatMoney, formatNumber } from '@/lib/format'
import { storePath } from '@/lib/store-address'
import { cn } from '@/lib/utils'
import type { Locale } from '@/stores/ui-store'
import type { CheckoutMessages } from '../messages'

/** The most a line may hold: 10, or the shown number when the pair says "only N left" (research.md R4). */
function maxQuantity(line: CartQuoteLine): number {
  return line.stock?.state === 'low' ? Math.min(line.stock.left, LINE_MAX_QUANTITY) : LINE_MAX_QUANTITY
}

function problemText(line: CartQuoteLine, t: CheckoutMessages, locale: Locale): string | null {
  switch (line.problem) {
    case 'unavailable':
      return t.problem.unavailable
    case 'sold_out':
      return t.problem.sold_out
    case 'not_enough':
      return line.stock?.state === 'low' ? t.problem.notEnoughLeft(formatNumber(line.stock.left, locale)) : t.problem.notEnough
    default:
      return null
  }
}

/**
 * The cart's lines as the quote describes them (FR-003, FR-006): photo, name,
 * size and color, price, line total, and what keeps a line from checkout.
 * `editable` adds the quantity stepper and remove; the checkout summary
 * shows the lines read only.
 */
export function CartLines({
  lines,
  home,
  locale,
  t,
  editable = false,
  onQuantity,
  onRemove,
}: {
  lines: readonly CartQuoteLine[]
  home: string
  locale: Locale
  t: CheckoutMessages
  editable?: boolean
  onQuantity?: (variantId: string, quantity: number) => void
  onRemove?: (variantId: string) => void
}) {
  return (
    <ul className="divide-y" aria-label={t.cartTitle}>
      {lines.map((line) => {
        const name = line.name ?? t.unavailableItem
        const problem = problemText(line, t, locale)
        return (
          <li key={line.variantId} className="flex gap-3 py-4 sm:gap-4 sm:py-5" data-testid="cart-line">
            <div
              className={cn(
                'shrink-0 overflow-hidden rounded-xl border bg-muted',
                editable ? 'size-20 sm:size-28' : 'size-16 sm:size-20',
                (line.problem === 'unavailable' || line.problem === 'sold_out') && 'opacity-60 grayscale',
              )}
              aria-hidden
            >
              {line.imageUrl ? (
                <img src={line.imageUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center text-muted-foreground">
                  <ImageOffIcon className="size-5" aria-hidden />
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1.5">
                  {line.productId ? (
                    <Link to={storePath(home, `p/${line.productId}`)} className="leading-snug font-medium break-words hover:underline">
                      {name}
                    </Link>
                  ) : (
                    <p className={cn('leading-snug font-medium', line.problem === 'unavailable' && 'text-muted-foreground')}>{name}</p>
                  )}
                  {line.size || line.color ? (
                    <ul className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
                      {line.size ? (
                        <li className="rounded-md bg-muted px-2 py-0.5">
                          {t.sizeLabel}: <span className="font-medium text-foreground">{line.size}</span>
                        </li>
                      ) : null}
                      {line.color ? (
                        <li className="rounded-md bg-muted px-2 py-0.5">
                          {t.colorLabel}: <span className="font-medium text-foreground">{line.color}</span>
                        </li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
                {editable ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="-me-1.5 -mt-1 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label={t.removeItem(name)}
                    onClick={() => onRemove?.(line.variantId)}
                  >
                    <Trash2Icon aria-hidden />
                  </Button>
                ) : line.lineTotal ? (
                  <p className="shrink-0 font-semibold tabular-nums">{formatMoney(line.lineTotal, locale)}</p>
                ) : null}
              </div>
              {line.unitPrice ? (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatMoney(line.unitPrice, locale)} {t.each}
                  {editable ? null : ` × ${formatNumber(line.quantity, locale)}`}
                </p>
              ) : null}
              {problem ? (
                <p className="w-fit rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive" role="status">
                  {problem}
                </p>
              ) : null}
              {editable ? (
                <div className="mt-auto flex items-center justify-between gap-3 pt-1">
                  {line.problem === 'unavailable' || line.problem === 'sold_out' ? (
                    <span />
                  ) : (
                    <QuantityStepper
                      value={line.quantity}
                      max={Math.max(line.quantity, maxQuantity(line))}
                      onChange={(next) => onQuantity?.(line.variantId, Math.min(next, maxQuantity(line)))}
                      locale={locale}
                      labels={t}
                    />
                  )}
                  {line.lineTotal ? (
                    <p className="font-semibold tabular-nums sm:text-lg">{formatMoney(line.lineTotal, locale)}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
