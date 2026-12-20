import { zodResolver } from '@hookform/resolvers/zod'
import {
  LOW_STOCK_THRESHOLD_MAX,
  type StoreSettings,
  type StoreSettingsUpdate,
  type StoreSettingsUpdateInput,
  storeSettingsUpdateSchema,
} from '@orderflow/shared'
import { CheckCircle2Icon, LockIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { FormField } from '@/components/form-field'
import { PageError, PageLoading } from '@/components/page-state'
import { PageHeader } from '@/components/page-header'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { errorFields } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useSettings, useUpdateSettings } from './api'
import { IdentityForm } from './components/identity-form'
import { LogoField } from './components/logo-field'
import { settingsMessages } from './messages'

const FIELDS = ['shippingFee', 'lowStockThreshold', 'requireDifferentReviewer'] as const
type Field = (typeof FIELDS)[number]

/**
 * The store's identity and logo (specs/012-release-candidate US1), then the
 * flat shipping fee, the low-stock threshold, and the different-reviewer
 * setting (specs/011-daily-dashboard US2–US4). Each form sends only what was
 * changed; the server holds the values and checks every change.
 */
export function SettingsPage() {
  const locale = useUiStore((state) => state.locale)
  const t = settingsMessages(locale)
  const settings = useSettings()

  return (
    <div className="grid gap-6">
      <PageHeader title={t.title} description={t.description} />
      {settings.isPending ? (
        <PageLoading />
      ) : settings.isError ? (
        settings.error instanceof ApiError && settings.error.status === 403 ? (
          <Alert>
            <LockIcon aria-hidden />
            <AlertDescription>{t.notAllowed}</AlertDescription>
          </Alert>
        ) : (
          <PageError onRetry={() => void settings.refetch()} />
        )
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base">{t.identity.title}</h2>
              </CardTitle>
              <p className="text-sm text-muted-foreground">{t.identity.hint}</p>
            </CardHeader>
            <CardContent className="grid gap-6">
              <LogoField settings={settings.data} />
              <IdentityForm settings={settings.data} />
            </CardContent>
          </Card>
          <SettingsForm settings={settings.data} />
        </>
      )}
    </div>
  )
}

function SettingsForm({ settings }: { settings: StoreSettings }) {
  const locale = useUiStore((state) => state.locale)
  const t = settingsMessages(locale)
  const update = useUpdateSettings()
  const form = useForm<StoreSettingsUpdateInput, unknown, StoreSettingsUpdate>({
    resolver: zodResolver(storeSettingsUpdateSchema),
    // Its own three fields only: the identity form owns the rest.
    defaultValues: {
      shippingFee: settings.shippingFee,
      lowStockThreshold: settings.lowStockThreshold,
      requireDifferentReviewer: settings.requireDifferentReviewer,
    },
  })
  const { errors, dirtyFields } = form.formState
  const fieldError = (field: Field) => {
    const code = errors[field]?.message
    return code ? (t.errors[code] ?? t.errors.invalid) : undefined
  }

  const onSubmit = form.handleSubmit((values) => {
    const changed: StoreSettingsUpdate = {}
    for (const field of FIELDS) {
      if (dirtyFields[field]) Object.assign(changed, { [field]: values[field] })
    }
    update.mutate(changed, {
      onSuccess: (saved) =>
        form.reset({
          shippingFee: saved.shippingFee,
          lowStockThreshold: saved.lowStockThreshold,
          requireDifferentReviewer: saved.requireDifferentReviewer,
        }),
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          if ((FIELDS as readonly string[]).includes(field)) form.setError(field as Field, { message: code })
        }
      },
    })
  })

  const generalError = update.isError && Object.keys(errorFields(update.error)).length === 0
  const isDirty = FIELDS.some((field) => dirtyFields[field])

  return (
    <form className="grid gap-4" onSubmit={onSubmit} noValidate>
      <Section title={t.shipping.title}>
        <FormField
          id="shippingFee"
          label={t.shipping.fee}
          inputMode="decimal"
          dir="ltr"
          className="max-w-40"
          hint={t.shipping.feeHint}
          error={fieldError('shippingFee')}
          {...form.register('shippingFee')}
        />
      </Section>

      <Section title={t.stock.title}>
        <FormField
          id="lowStockThreshold"
          label={t.stock.threshold}
          type="number"
          inputMode="numeric"
          min={0}
          max={LOW_STOCK_THRESHOLD_MAX}
          step={1}
          dir="ltr"
          className="max-w-28"
          hint={t.stock.thresholdHint}
          error={fieldError('lowStockThreshold')}
          {...form.register('lowStockThreshold', {
            // An empty box stays a string, so the schema refuses it instead of reading 0.
            setValueAs: (value: unknown) =>
              typeof value === 'string' && value.trim() !== '' ? Number(value) : value,
          })}
        />
      </Section>

      <Section title={t.review.title}>
        <Controller
          control={form.control}
          name="requireDifferentReviewer"
          render={({ field }) => (
            <div className="flex items-start gap-3">
              <Checkbox
                id="requireDifferentReviewer"
                className="mt-0.5"
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                aria-describedby="requireDifferentReviewer-hint"
              />
              <div className="grid gap-1">
                <Label htmlFor="requireDifferentReviewer">{t.review.differentReviewer}</Label>
                <p id="requireDifferentReviewer-hint" className="text-xs text-muted-foreground">
                  {t.review.differentReviewerHint}
                </p>
              </div>
            </div>
          )}
        />
      </Section>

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
          {update.isPending ? t.saving : t.save}
        </Button>
      </div>
    </form>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base">{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
