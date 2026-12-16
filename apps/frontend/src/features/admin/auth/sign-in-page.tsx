import { zodResolver } from '@hookform/resolvers/zod'
import { signInSchema, type SignInInput } from '@orderflow/shared'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { FormField } from '@/components/form-field'
import { PasswordField } from '@/components/password-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useSignIn } from './api'
import { authMessages } from './messages'

export function SignInPage() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const navigate = useNavigate()
  const signIn = useSignIn()
  const form = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((input) =>
    signIn.mutate(input, { onSuccess: () => navigate('/', { replace: true }) }),
  )

  // FR-004: one message, whether the email or the password is wrong.
  const code = signIn.isError ? errorCode(signIn.error) : null
  const serverError = signIn.isError
    ? code === 'invalid_credentials'
      ? t.signIn.wrong
      : codeMessage(locale, code ?? undefined)
    : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t.signIn.title}</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4" onSubmit={onSubmit} noValidate>
          <FormField
            id="email"
            label={t.email}
            type="email"
            autoComplete="email"
            dir="ltr"
            error={errors.email ? codeMessage(locale, errors.email.message) : undefined}
            {...form.register('email')}
          />
          <PasswordField
            id="password"
            label={t.password}
            autoComplete="current-password"
            error={errors.password ? codeMessage(locale, 'required') : undefined}
            {...form.register('password')}
          />
          {serverError ? (
            <Alert variant="destructive">
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" disabled={signIn.isPending} aria-busy={signIn.isPending}>
            {signIn.isPending ? t.signIn.submitting : t.signIn.submit}
          </Button>
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <Link className="underline" to="/forgot-password">
              {t.signIn.forgot}
            </Link>
            <span className="text-muted-foreground">
              {t.signIn.noAccount}{' '}
              <Link className="underline" to="/register">
                {t.signIn.register}
              </Link>
            </span>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
