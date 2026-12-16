import { zodResolver } from '@hookform/resolvers/zod'
import { forgotPasswordSchema, type ForgotPasswordInput } from '@orderflow/shared'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { FormField } from '@/components/form-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useForgotPassword } from './api'
import { authMessages } from './messages'

/** FR-003: the same answer whether or not the email has an account. */
export function ForgotPasswordPage() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const forgot = useForgotPassword()
  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  })
  const { errors } = form.formState

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t.forgot.title}</h1>
        </CardTitle>
        <CardDescription>{t.forgot.description}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {forgot.isSuccess ? (
          <p role="status">{t.forgot.sent}</p>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={form.handleSubmit((input) => forgot.mutate(input))}
            noValidate
          >
            <FormField
              id="email"
              label={t.email}
              type="email"
              autoComplete="email"
              dir="ltr"
              error={errors.email ? codeMessage(locale, errors.email.message) : undefined}
              {...form.register('email')}
            />
            {forgot.isError ? (
              <Alert variant="destructive">
                <AlertDescription>{codeMessage(locale, errorCode(forgot.error))}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={forgot.isPending}>
              {t.forgot.submit}
            </Button>
          </form>
        )}
        <Link className="text-sm underline" to="/sign-in">
          {t.forgot.back}
        </Link>
      </CardContent>
    </Card>
  )
}
