import { EGYPT_GOVERNORATES } from '@orderflow/shared'
import type { ComponentProps } from 'react'
import { Label } from '@/components/ui/label'
import type { Locale } from '@/stores/ui-store'

/**
 * Egypt's governorates, named in the customer's language; the value sent is
 * the fixed key (specs/005-storefront-checkout research.md R9). Shared by the
 * storefront checkout and the admin order form. A native select: it opens the phone's own
 * picker, which suits a long list on a small screen.
 */
export function GovernorateSelect({
  id,
  label,
  placeholder,
  error,
  locale,
  ...select
}: ComponentProps<'select'> & { id: string; label: string; placeholder: string; error?: string; locale: Locale }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-10 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
        {...select}
      >
        <option value="">{placeholder}</option>
        {EGYPT_GOVERNORATES.map((governorate) => (
          <option key={governorate.key} value={governorate.key}>
            {governorate[locale]}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
