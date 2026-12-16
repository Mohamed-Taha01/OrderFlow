import { zodResolver } from '@hookform/resolvers/zod'
import { createStoreSchema, type CreateStoreInput } from '@orderflow/shared'
import { useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router'
import { StoreIcon } from 'lucide-react'
import { IconBadge } from '@/components/icon-badge'
import { FormField } from '@/components/form-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode, errorFields } from '@/lib/error-messages'
import { storefrontAddress } from '@/lib/store-address'
import { useUiStore } from '@/stores/ui-store'
import { useCreateStore } from './api'
import { storeMessages } from './messages'

const FIELDS = ['name', 'slug', 'storeCode'] as const

export function CreateStorePage() {
  const locale = useUiStore((state) => state.locale)
  const t = storeMessages(locale).create
  const navigate = useNavigate()
  const create = useCreateStore()
  const form = useForm<CreateStoreInput>({
    resolver: zodResolver(createStoreSchema),
    defaultValues: { name: '', slug: '', storeCode: '' },
  })
  const { errors } = form.formState
  const slug = useWatch({ control: form.control, name: 'slug' })

  const onSubmit = form.handleSubmit((input) =>
    create.mutate(input, {
      onSuccess: () => navigate('/', { replace: true }),
      onError: (error) => {
        // FR-011: a taken slug or code is shown under its own field.
        for (const [field, code] of Object.entries(errorFields(error))) {
          if ((FIELDS as readonly string[]).includes(field)) {
            form.setError(field as (typeof FIELDS)[number], { message: code })
          }
        }
      },
    }),
  )

  const code = create.isError ? errorCode(create.error) : null
  const generalError =
    create.isError && Object.keys(errorFields(create.error)).length === 0
      ? code === 'already_has_store'
        ? t.alreadyHasStore
        : codeMessage(locale, code ?? undefined)
      : null

  const fieldError = (field: (typeof FIELDS)[number]) =>
    errors[field] ? codeMessage(locale, errors[field]?.message) : undefined

  return (
    <Card>
      <CardHeader>
        <IconBadge>
          <StoreIcon aria-hidden />
        </IconBadge>
        <CardTitle>
          <h1>{t.title}</h1>
        </CardTitle>
        <CardDescription>{t.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4" onSubmit={onSubmit} noValidate>
          <FormField id="name" label={t.name} error={fieldError('name')} {...form.register('name')} />
          <FormField
            id="slug"
            label={t.slug}
            dir="ltr"
            autoCapitalize="none"
            spellCheck={false}
            hint={`${t.slugHint} ${storefrontAddress(slug || 'runx')}`}
            error={fieldError('slug')}
            {...form.register('slug', {
              setValueAs: (value: string) => value.trim().toLowerCase(),
            })}
          />
          <FormField
            id="storeCode"
            label={t.storeCode}
            dir="ltr"
            maxLength={4}
            className="uppercase"
            hint={t.storeCodeHint}
            error={fieldError('storeCode')}
            {...form.register('storeCode', {
              onChange: (event: { target: HTMLInputElement }) => {
                event.target.value = event.target.value.toUpperCase()
              },
            })}
          />
          {generalError ? (
            <Alert variant="destructive">
              <AlertDescription>{generalError}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" disabled={create.isPending}>
            {t.submit}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
