import { CheckCircle2Icon, Loader2Icon, MailCheckIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { IconBadge } from '@/components/icon-badge'
import { useNavigate, useSearchParams } from 'react-router'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode } from '@/lib/error-messages'
import { useUiStore } from '@/stores/ui-store'
import { useMe, useResendConfirmation, useVerifyEmail } from './api'
import { authMessages } from './messages'

/**
 * Two jobs: with `?token=` it POSTs the token back (mail scanners only follow
 * GET links, so the link itself changes nothing); without it, it tells the
 * signed-in person to check their mail and lets them ask for a new link.
 */
export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const token = params.get('token')
  return token ? <ConfirmToken token={token} /> : <CheckYourMail />
}

function ConfirmToken({ token }: { token: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const navigate = useNavigate()
  const verify = useVerifyEmail()
  const me = useMe()
  const sent = useRef(false)

  // The `me` loaded with this page may predate the confirmation: read it
  // again, so routing sees the confirmed email.
  const continueToAdmin = async () => {
    await me.refetch()
    navigate('/', { replace: true })
  }

  useEffect(() => {
    if (sent.current) return
    sent.current = true
    verify.mutate(token)
  }, [token, verify])

  const working = verify.isPending || verify.isIdle
  return (
    <Card>
      <CardHeader>
        <IconBadge>
          {working ? (
            <Loader2Icon className="animate-spin" aria-hidden />
          ) : verify.isSuccess ? (
            <CheckCircle2Icon aria-hidden />
          ) : (
            <MailCheckIcon aria-hidden />
          )}
        </IconBadge>
        <CardTitle>
          <h1>{t.verify.title}</h1>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {working ? (
          <p role="status">{t.verify.confirming}</p>
        ) : verify.isSuccess ? (
          <>
            <p role="status">{t.verify.confirmed}</p>
            <Button type="button" disabled={me.isFetching} onClick={() => void continueToAdmin()}>
              {t.verify.continue}
            </Button>
          </>
        ) : (
          <Alert variant="destructive">
            <AlertDescription>
              {errorCode(verify.error) === 'link_invalid'
                ? t.verify.invalid
                : codeMessage(locale, errorCode(verify.error))}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}

function CheckYourMail() {
  const locale = useUiStore((state) => state.locale)
  const t = authMessages(locale)
  const me = useMe()
  const resend = useResendConfirmation()

  return (
    <Card>
      <CardHeader>
        <IconBadge>
          <MailCheckIcon aria-hidden />
        </IconBadge>
        <CardTitle>
          <h1>{t.verify.title}</h1>
        </CardTitle>
        <CardDescription>
          {t.verify.sent} <bdi dir="ltr">{me.data?.user.email}</bdi>
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm">{t.verify.instructions}</p>
        {resend.isSuccess ? <p role="status">{t.verify.resent}</p> : null}
        {resend.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{codeMessage(locale, errorCode(resend.error))}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={resend.isPending}
          onClick={() => resend.mutate()}
        >
          {t.verify.resend}
        </Button>
      </CardContent>
    </Card>
  )
}

