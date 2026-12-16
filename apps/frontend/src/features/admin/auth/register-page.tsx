import { zodResolver } from '@hookform/resolvers/zod'
import { registerSchema, type RegisterInput } from '@orderflow/shared'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { FormField } from '@/components/form-field'
import { PasswordField } from '@/components/password-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode, errorFields } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useRegister } from './api'
import { authMessages } from './messages'

export function RegisterPage() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const navigate = useNavigate()
  const register = useRegister()
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: '', password: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((input) =>
    register.mutate(input, {
      onSuccess: () => navigate('/verify-email', { replace: true }),
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          if (field === 'email' || field === 'password') {
            form.setError(field, { message: code })
          }
        }
      },
    }),
  )

  const serverError =
    register.isError && Object.keys(errorFields(register.error)).length === 0
      ? codeMessage(locale, errorCode(register.error))
      : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t.register.title}</h1>
        </CardTitle>
        <CardDescription>{t.register.description}</CardDescription>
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
            autoComplete="new-password"
            hint={t.passwordHint}
            error={errors.password ? codeMessage(locale, errors.password.message) : undefined}
            {...form.register('password')}
          />
          {serverError ? (
            <Alert variant="destructive">
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" disabled={register.isPending}>
            {t.register.submit}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {t.register.haveAccount}{' '}
            <Link className="underline" to="/sign-in">
              {t.register.signIn}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
