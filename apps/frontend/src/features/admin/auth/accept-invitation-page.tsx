import { zodResolver } from '@hookform/resolvers/zod'
import { passwordSchema } from '@orderflow/shared'
import { useForm } from 'react-hook-form'
import { useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { PasswordField } from '@/components/password-field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode, errorFields } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useAcceptInvitation } from './api'
import { authMessages } from './messages'

const formSchema = z.object({ password: passwordSchema })

/**
 * E-12: the employee opens the emailed link, chooses a password, and lands
 * in the store. The token is POSTed with the password, never on page load.
 */
export function AcceptInvitationPage() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const accept = useAcceptInvitation()
  const form = useForm<{ password: string }>({
    resolver: zodResolver(formSchema),
    defaultValues: { password: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(({ password }) =>
    accept.mutate(
      { token, password },
      {
        onSuccess: () => navigate('/', { replace: true }),
        onError: (error) => {
          const field = errorFields(error).password
          if (field) form.setError('password', { message: field })
        },
      },
    ),
  )

  const code = accept.isError ? errorCode(accept.error) : null
  const linkInvalid = !token || code === 'link_invalid' || errorFields(accept.error).token

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{t.accept.title}</h1>
        </CardTitle>
        {!linkInvalid ? <CardDescription>{t.accept.description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        {linkInvalid ? (
          <Alert variant="destructive">
            <AlertDescription>{t.accept.invalid}</AlertDescription>
          </Alert>
        ) : (
          <form className="grid gap-4" onSubmit={onSubmit} noValidate>
            <PasswordField
              id="password"
              label={t.password}
              autoComplete="new-password"
              hint={t.passwordHint}
              error={errors.password ? codeMessage(locale, errors.password.message) : undefined}
              {...form.register('password')}
            />
            {accept.isError && !errorFields(accept.error).password ? (
              <Alert variant="destructive">
                <AlertDescription>{codeMessage(locale, code ?? undefined)}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={accept.isPending}>
              {t.accept.submit}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
