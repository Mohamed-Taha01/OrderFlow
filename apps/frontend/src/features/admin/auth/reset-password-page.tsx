import { zodResolver } from '@hookform/resolvers/zod'
import { passwordSchema } from '@orderflow/shared'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'
import { z } from 'zod'
import { PasswordField } from '@/components/password-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode, errorFields } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useResetPassword } from './api'
import { authMessages } from './messages'

const formSchema = z.object({ password: passwordSchema })

/** Opened from the reset mail. The token is POSTed with the new password, never on page load. */
export function ResetPasswordPage() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const reset = useResetPassword()
  const form = useForm<{ password: string }>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(({ password }) =>
    reset.mutate(
      { token, password },
      {
        onError: (error) => {
          const field = errorFields(error).password
          if (field) form.setError('password', { message: field })
        },
      },
    ),
  )

  const code = reset.isError ? errorCode(reset.error) : null
  const linkInvalid = !token || code === 'link_invalid'

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t.reset.title}</h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {reset.isSuccess ? (
          <>
            <p role="status">{t.reset.done}</p>
            <Link className="underline" to="/sign-in">
              {t.register.signIn}
            </Link>
          </>
        ) : linkInvalid ? (
          <>
            <Alert variant="destructive">
              <AlertDescription>{t.reset.invalid}</AlertDescription>
            </Alert>
            <Link className="text-sm underline" to="/forgot-password">
              {t.signIn.forgot}
            </Link>
          </>
        ) : (
          <form className="grid gap-4" onSubmit={onSubmit} noValidate>
            <PasswordField
              id="password"
              label={t.newPassword}
              autoComplete="new-password"
              hint={t.passwordHint}
              error={errors.password ? codeMessage(locale, errors.password.message) : undefined}
              {...form.register('password')}
            />
            {reset.isError && !errorFields(reset.error).password ? (
              <Alert variant="destructive">
                <AlertDescription>{codeMessage(locale, code ?? undefined)}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={reset.isPending}>
              {t.reset.submit}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
