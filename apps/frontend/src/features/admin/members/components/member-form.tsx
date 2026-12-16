import { zodResolver } from '@hookform/resolvers/zod'
import {
  emailSchema,
  PERMISSION_PRESETS,
  PRESET_NAMES,
  permissionListSchema,
  type PermissionKey,
  type PresetName,
} from '@orderflow/shared'
import { useId } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { z } from 'zod'
import { FormField } from '@/components/form-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { codeMessage } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { memberMessages, PERMISSION_AREAS } from '../messages'

export interface MemberFormValues {
  email: string
  permissions: PermissionKey[]
}

const addSchema = z.object({ email: emailSchema, permissions: permissionListSchema })
const editSchema = z.object({ email: z.string(), permissions: permissionListSchema })

/**
 * The permission boxes (FR-017): a preset fills them, then any box can change.
 * `members.manage` is the owner's alone, so its box is shown but locked. With
 * `withEmail` it is the add form; without, it edits an employee's boxes.
 */
export function MemberForm({
  withEmail,
  initial = [],
  pending,
  error,
  emailError,
  onSubmit,
  onCancel,
}: {
  withEmail: boolean
  initial?: readonly PermissionKey[]
  pending: boolean
  error?: string | null
  emailError?: string | null
  onSubmit: (values: MemberFormValues) => void
  onCancel?: () => void
}) {
  const locale = useUiStore((state) => state.locale)
  const t = memberMessages(locale)
  const presetId = useId()
  const form = useForm<MemberFormValues>({
    resolver: zodResolver(withEmail ? addSchema : editSchema),
    defaultValues: { email: '', permissions: [...initial] },
  })
  const { errors } = form.formState

  const applyPreset = (name: string) => {
    if (!PRESET_NAMES.includes(name as PresetName)) return
    form.setValue('permissions', [...PERMISSION_PRESETS[name as PresetName]], { shouldDirty: true })
  }

  return (
    <form className="grid gap-5" onSubmit={form.handleSubmit(onSubmit)} noValidate>
      {withEmail ? (
        <FormField
          id="member-email"
          label={t.email}
          type="email"
          dir="ltr"
          autoComplete="off"
          error={
            emailError ?? (errors.email ? codeMessage(locale, errors.email.message) : undefined)
          }
          {...form.register('email')}
        />
      ) : null}

      <div className="grid gap-1.5">
        <Label htmlFor={presetId}>{t.preset}</Label>
        <select
          id={presetId}
          className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:max-w-xs"
          defaultValue=""
          aria-describedby={`${presetId}-hint`}
          onChange={(event) => applyPreset(event.target.value)}
        >
          <option value="">{t.presetNone}</option>
          {PRESET_NAMES.map((name) => (
            <option key={name} value={name}>
              {t.presets[name]}
            </option>
          ))}
        </select>
        <p id={`${presetId}-hint`} className="text-xs text-muted-foreground">
          {t.presetHint}
        </p>
      </div>

      <Controller
        control={form.control}
        name="permissions"
        render={({ field }) => (
          <fieldset className="grid gap-4">
            <legend className="mb-2 text-sm font-medium">{t.permissions}</legend>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {PERMISSION_AREAS.map(({ area, keys }) => (
                <fieldset key={area} className="grid content-start gap-2.5 rounded-xl border bg-background p-4">
                  <legend className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t.areas[area]}
                  </legend>
                  {keys.map((key) => {
                    const id = `perm-${key}`
                    const ownerOnly = key === 'members.manage'
                    return (
                      <div key={key} className="flex items-center gap-2">
                        <Checkbox
                          id={id}
                          checked={!ownerOnly && field.value.includes(key)}
                          disabled={ownerOnly}
                          onCheckedChange={(checked) =>
                            field.onChange(
                              checked === true
                                ? [...field.value, key]
                                : field.value.filter((value) => value !== key),
                            )
                          }
                        />
                        <Label htmlFor={id} className="font-normal">
                          {t.keys[key]}
                          {ownerOnly ? (
                            <span className="text-xs text-muted-foreground ms-1">({t.ownerOnly})</span>
                          ) : null}
                        </Label>
                      </div>
                    )
                  })}
                </fieldset>
              ))}
            </div>
          </fieldset>
        )}
      />

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {t.save}
        </Button>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t.cancel}
          </Button>
        ) : null}
      </div>
    </form>
  )
}
