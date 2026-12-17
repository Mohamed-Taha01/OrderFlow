import type { StorefrontProduct, StorefrontVariant } from '@orderflow/shared'
import type { Choice } from '../choice'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/**
 * Whether a value can be chosen given the other option (FR-012, FR-017): a
 * pair that does not exist is not offered, and a sold-out pair cannot become
 * the selection.
 */
function available(variants: StorefrontVariant[]): boolean {
  return variants.some((variant) => variant.stock.state !== 'sold_out')
}

function OptionGroup({
  label,
  values,
  selected,
  isAvailable,
  onSelect,
  unavailableLabel,
}: {
  label: string
  values: string[]
  selected?: string
  isAvailable: (value: string) => boolean
  onSelect: (value: string | undefined) => void
  unavailableLabel: string
}) {
  if (values.length === 0) return null
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-3 text-sm font-semibold">
        {label}
        {selected ? <span className="ms-2 font-normal text-muted-foreground">{selected}</span> : null}
      </legend>
      <div className="flex flex-wrap gap-2">
        {values.map((value) => {
          const enabled = isAvailable(value)
          const current = value === selected
          return (
            <button
              key={value}
              type="button"
              aria-pressed={current}
              disabled={!enabled}
              aria-label={enabled ? value : `${value} (${unavailableLabel})`}
              onClick={() => onSelect(current && values.length > 1 ? undefined : value)}
              className={cn(
                'h-11 min-w-12 rounded-xl border px-4 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                // Four looks: available, chosen, sold out, and chosen but sold out. A sold-out
                // value is never filled, so it cannot read as a valid choice.
                enabled && !current && 'bg-background hover:border-foreground/40',
                enabled && current && 'border-primary bg-primary text-primary-foreground',
                !enabled &&
                  'cursor-not-allowed border-dashed bg-muted/40 text-muted-foreground line-through decoration-muted-foreground/70',
                !enabled && current && 'border-solid border-muted-foreground/50 ring-2 ring-muted-foreground/20',
              )}
            >
              {value}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Size and color buttons for one product; the choice itself lives in the address. */
export function OptionPicker({
  product,
  choice,
  onChange,
}: {
  product: StorefrontProduct
  choice: Choice
  onChange: (choice: Choice) => void
}) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  const withSize = (size: string) =>
    product.variants.filter((v) => v.size === size && (!choice.color || v.color === choice.color))
  const withColor = (color: string) =>
    product.variants.filter((v) => v.color === color && (!choice.size || v.size === choice.size))

  return (
    <div className="grid gap-6">
      <OptionGroup
        label={t.color}
        values={product.colors}
        selected={choice.color}
        isAvailable={(color) => available(withColor(color))}
        onSelect={(color) => onChange({ ...choice, color })}
        unavailableLabel={t.outOfStock}
      />
      <OptionGroup
        label={t.size}
        values={product.sizes}
        selected={choice.size}
        isAvailable={(size) => available(withSize(size))}
        onSelect={(size) => onChange({ ...choice, size })}
        unavailableLabel={t.outOfStock}
      />
    </div>
  )
}
