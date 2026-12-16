import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { messages } from '@/lib/messages'
import { useUiStore } from '@/stores/ui-store'

/**
 * A password input with a show/hide button at its end, instead of a second
 * "confirm password" field: people check what they typed, and a mistake is
 * fixed by the reset link. Same label, hint and error wiring as FormField.
 */
export function PasswordField({
  id,
  label,
  error,
  hint,
  className,
  ...input
}: Omit<ComponentProps<typeof Input>, 'type'> & {
  id: string
  label: string
  error?: string
  hint?: string
}) {
  const copy = messages(useUiStore((state) => state.locale))
  const [visible, setVisible] = useState(false)
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {/* The input reads left to right, so its button sits on the right in Arabic too. */}
      <div className="relative" dir="ltr">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          dir="ltr"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={['pe-9', className].filter(Boolean).join(' ')}
          {...input}
        />
        <button
          type="button"
          className="absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          aria-label={visible ? copy.hidePassword : copy.showPassword}
          aria-controls={id}
          aria-pressed={visible}
          onClick={() => setVisible((shown) => !shown)}
        >
          {visible ? <EyeOffIcon className="size-4" aria-hidden /> : <EyeIcon className="size-4" aria-hidden />}
        </button>
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
