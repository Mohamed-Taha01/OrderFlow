import { zodResolver } from '@hookform/resolvers/zod'
import { type StoreSettings, STORE_DESCRIPTION_MAX, storeIdentityUpdateFields } from '@orderflow/shared'
import { CheckCircle2Icon, XIcon } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { selectClass, textareaClass } from '@/components/field-styles'
import { FormField } from '@/components/form-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { errorFields } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useUpdateSettings } from '../api'
import { settingsMessages } from '../messages'

/**
 * The form always validates every identity field, so the phone is required
 * here even though the API takes a save without it (spec FR-002, research.md
 * R6): a store without a phone cannot save its identity from this screen
 * until one is typed.
 */
const identitySchema = z.object({
  name: storeIdentityUpdateFields.name.unwrap(),
  primaryColor: storeIdentityUpdateFields.primaryColor.unwrap(),
  defaultLanguage: storeIdentityUpdateFields.defaultLanguage.unwrap(),
  description: storeIdentityUpdateFields.description.unwrap(),
  contactPhone: storeIdentityUpdateFields.contactPhone.unwrap(),
  contactEmail: storeIdentityUpdateFields.contactEmail.unwrap(),
  contactAddress: storeIdentityUpdateFields.contactAddress.unwrap(),
})
type IdentityInput = z.input<typeof identitySchema>
type IdentityOutput = z.output<typeof identitySchema>

const FIELDS = [
  'name',
  'primaryColor',
  'defaultLanguage',
  'description',
  'contactPhone',
  'contactEmail',
  'contactAddress',
] as const
type Field = (typeof FIELDS)[number]

/** Text boxes show '' for what is not set; the schema turns '' back into null. */
function formValues(settings: StoreSettings): IdentityInput {
  return {
    name: settings.name,
    primaryColor: settings.primaryColor,
    defaultLanguage: settings.defaultLanguage,
    description: settings.description ?? '',
    contactPhone: settings.contactPhone ?? '',
    contactEmail: settings.contactEmail ?? '',
    contactAddress: settings.contactAddress ?? '',
  }
}

/** An empty color box means "no color", not an invalid color. */
const colorValue = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value)

/**
 * specs/012-release-candidate US1: the store's name, color, default language,
 * description, and contact details. It sends only the changed fields; what is
 * fixed at creation is shown, never sent.
 */
export function IdentityForm({ settings }: { settings: StoreSettings }) {
  const locale = useUiStore((state) => state.locale)
  const t = settingsMessages(locale)
  const update = useUpdateSettings()
  const form = useForm<IdentityInput, unknown, IdentityOutput>({
    resolver: zodResolver(identitySchema),
    defaultValues: formValues(settings),
  })
  const { errors, dirtyFields } = form.formState
  const fieldError = (field: Field) => {
    const code = errors[field]?.message
    return code ? (t.errors[code] ?? t.errors.invalid) : undefined
  }
  const color = useWatch({ control: form.control, name: 'primaryColor' })
  const description = useWatch({ control: form.control, name: 'description' }) ?? ''

  const onSubmit = form.handleSubmit((values) => {
    const changed: Partial<IdentityOutput> = {}
    for (const field of FIELDS) {
      if (dirtyFields[field]) Object.assign(changed, { [field]: values[field] })
    }
    update.mutate(changed, {
      onSuccess: (saved) => form.reset(formValues(saved)),
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          if ((FIELDS as readonly string[]).includes(field)) form.setError(field as Field, { message: code })
        }
      },
    })
  })

  const generalError = update.isError && Object.keys(errorFields(update.error)).length === 0
  const isDirty = FIELDS.some((field) => dirtyFields[field])
  const validColor = typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#000000'

  return (
    <form className="grid gap-5" onSubmit={onSubmit} noValidate aria-label={t.identity.title}>
      <FormField id="name" label={t.identity.name} error={fieldError('name')} {...form.register('name')} />

      <div className="grid gap-1.5">
        <Label htmlFor="primaryColor">{t.identity.color}</Label>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={t.identity.colorPicker}
            className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
            value={validColor}
            onChange={(event) =>
              form.setValue('primaryColor', event.target.value, { shouldDirty: true, shouldValidate: true })
            }
          />
          <input
            id="primaryColor"
            dir="ltr"
            placeholder="#0f766e"
            className={`${selectClass} w-32 font-mono`}
            aria-invalid={errors.primaryColor ? true : undefined}
            aria-describedby="primaryColor-hint"
            {...form.register('primaryColor', { setValueAs: colorValue })}
          />
          {color ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t.identity.clearColor}
              onClick={() => form.setValue('primaryColor', null, { shouldDirty: true, shouldValidate: true })}
            >
              <XIcon aria-hidden />
            </Button>
          ) : null}
        </div>
        <p id="primaryColor-hint" className="text-xs text-muted-foreground">
          {t.identity.colorHint}
        </p>
        {fieldError('primaryColor') ? (
          <p className="text-sm text-destructive">{fieldError('primaryColor')}</p>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="defaultLanguage">{t.identity.language}</Label>
        <select
          id="defaultLanguage"
          className={`${selectClass} max-w-48`}
          aria-describedby="defaultLanguage-hint"
          {...form.register('defaultLanguage')}
        >
          <option value="ar">{t.identity.languages.ar}</option>
          <option value="en">{t.identity.languages.en}</option>
        </select>
        <p id="defaultLanguage-hint" className="text-xs text-muted-foreground">
          {t.identity.languageHint}
        </p>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="description">{t.identity.about}</Label>
        <textarea
          id="description"
          rows={3}
          maxLength={STORE_DESCRIPTION_MAX}
          className={textareaClass}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby="description-hint"
          {...form.register('description')}
        />
        <p id="description-hint" className="text-xs text-muted-foreground">
          {t.identity.aboutHint(description.length, STORE_DESCRIPTION_MAX)}
        </p>
        {fieldError('description') ? (
          <p className="text-sm text-destructive">{fieldError('description')}</p>
        ) : null}
      </div>

      <fieldset className="grid gap-4">
        <legend className="mb-2 text-sm font-semibold">{t.identity.contact}</legend>
        <FormField
          id="contactPhone"
          label={t.identity.phone}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          className="max-w-56"
          required
          hint={t.identity.phoneHint}
          error={fieldError('contactPhone')}
          {...form.register('contactPhone')}
        />
        <FormField
          id="contactEmail"
          label={t.identity.email}
          type="email"
          dir="ltr"
          className="max-w-80"
          error={fieldError('contactEmail')}
          {...form.register('contactEmail')}
        />
        <FormField
          id="contactAddress"
          label={t.identity.address}
          error={fieldError('contactAddress')}
          {...form.register('contactAddress')}
        />
      </fieldset>

      <dl className="grid gap-3 rounded-lg border bg-muted/40 p-4 text-sm sm:grid-cols-2">
        <p className="text-xs text-muted-foreground sm:col-span-2">{t.identity.fixed}</p>
        {(
          [
            [t.identity.slug, settings.slug],
            [t.identity.storeCode, settings.storeCode],
            [t.identity.currency, settings.currency],
            [t.identity.timezone, settings.timezone],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="grid gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd dir="ltr" className="text-start font-medium">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {generalError ? (
        <Alert variant="destructive">
          <AlertDescription>{t.saveFailed}</AlertDescription>
        </Alert>
      ) : null}
      {update.isSuccess && !isDirty ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
          <CheckCircle2Icon className="size-4" aria-hidden />
          {t.saved}
        </p>
      ) : null}
      <div>
        <Button type="submit" disabled={!isDirty || update.isPending}>
          {update.isPending ? t.saving : t.identity.save}
        </Button>
      </div>
    </form>
  )
}
