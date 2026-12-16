import type { MemberSummary } from '@orderflow/shared'
import {
  CheckCircle2Icon,
  MailIcon,
  PencilIcon,
  PowerIcon,
  PowerOffIcon,
  UserPlusIcon,
} from 'lucide-react'
import { useState } from 'react'
import { PageError, PageLoading } from '@/components/page-state'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { codeMessage, errorCode } from '@/lib/error-messages'
import { messages } from '@/lib/messages'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { useAddMember, useMembers, useResendInvitation, useUpdateMember } from './api'
import { MemberForm } from './components/member-form'
import { memberMessages } from './messages'

/** The owner's team (US4): add, change boxes, disable or enable, and resend a link. */
export function MembersPage() {
  const locale = useUiStore((state) => state.locale)
  const t = memberMessages(locale)
  const members = useMembers()
  const add = useAddMember()
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (members.isPending) return <PageLoading />
  if (members.isError) return <PageError onRetry={() => void members.refetch()} />

  const addCode = add.isError ? errorCode(add.error) : null

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-sm text-muted-foreground">{t.subtitle}</p>
        </div>
        {!adding ? (
          <Button type="button" onClick={() => (setAdding(true), setNotice(null))}>
            <UserPlusIcon aria-hidden />
            {t.add}
          </Button>
        ) : null}
      </div>

      {notice ? (
        <Alert role="status" className="border-emerald-600/20 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <CheckCircle2Icon aria-hidden />
          <AlertDescription className="text-current">{notice}</AlertDescription>
        </Alert>
      ) : null}

      {adding ? (
        <Card className="ring-primary/30">
          <CardHeader className="border-b">
            <CardTitle className="text-base">
              <h2>{t.addTitle}</h2>
            </CardTitle>
            <CardDescription>{t.addHint}</CardDescription>
          </CardHeader>
          <CardContent>
            <MemberForm
              withEmail
              pending={add.isPending}
              emailError={addCode === 'email_taken' ? t.emailTaken : null}
              error={addCode && addCode !== 'email_taken' ? codeMessage(locale, addCode) : null}
              onCancel={() => setAdding(false)}
              onSubmit={(values) =>
                add.mutate(values, {
                  onSuccess: () => {
                    setAdding(false)
                    setNotice(t.added)
                  },
                })
              }
            />
          </CardContent>
        </Card>
      ) : null}

      <Card className="py-0">
        <ul className="divide-y">
          {members.data.map((member) => (
            <MemberRow key={member.id} member={member} onNotice={setNotice} />
          ))}
        </ul>
      </Card>
    </div>
  )
}

function MemberRow({
  member,
  onNotice,
}: {
  member: MemberSummary
  onNotice: (text: string) => void
}) {
  const locale = useUiStore((state) => state.locale)
  const t = memberMessages(locale)
  const update = useUpdateMember()
  const resend = useResendInvitation()
  const [editing, setEditing] = useState(false)

  const failure = update.isError ? update.error : resend.isError ? resend.error : null
  const failureCode = failure ? errorCode(failure) : null
  const failureText =
    failureCode === 'owner_locked'
      ? t.ownerLocked
      : failureCode === 'already_accepted'
        ? t.alreadyAccepted
        : failure
          ? codeMessage(locale, failureCode ?? undefined)
          : null

  const summary = member.isOwner
    ? t.allPermissions
    : member.permissions.length === 0
      ? t.noPermissions
      : member.permissions.map((key) => t.keys[key]).join(locale === 'ar' ? '، ' : ', ')

  return (
    <li className="grid gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-4">
        <MemberAvatar email={member.email} muted={member.status === 'Disabled'} />
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <bdi dir="ltr" className="truncate font-medium">
              {member.email}
            </bdi>
            {member.isOwner ? <Badge>{messages(locale).owner}</Badge> : null}
            {member.invited ? (
              <Badge
                variant="outline"
                className="border-amber-500/40 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
              >
                {t.invited}
              </Badge>
            ) : null}
            {member.status === 'Disabled' ? <Badge variant="destructive">{t.disabled}</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">{summary}</p>
        </div>

        {!member.isOwner && !editing ? (
          <div className="flex flex-wrap gap-2 sm:ms-auto">
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
              <PencilIcon aria-hidden />
              {t.edit}
            </Button>
            {member.invited ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={resend.isPending}
                onClick={() => resend.mutate(member.id, { onSuccess: () => onNotice(t.resent) })}
              >
                <MailIcon aria-hidden />
                {t.resend}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={member.status === 'Active' ? 'ghost' : 'outline'}
              className={cn(member.status === 'Active' && 'text-destructive hover:bg-destructive/10 hover:text-destructive')}
              disabled={update.isPending}
              onClick={() =>
                update.mutate({
                  id: member.id,
                  status: member.status === 'Active' ? 'Disabled' : 'Active',
                })
              }
            >
              {member.status === 'Active' ? <PowerOffIcon aria-hidden /> : <PowerIcon aria-hidden />}
              {member.status === 'Active' ? t.disable : t.enable}
            </Button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <div className="rounded-xl border bg-muted/30 p-4">
          <MemberForm
            withEmail={false}
            initial={member.permissions}
            pending={update.isPending}
            onCancel={() => setEditing(false)}
            onSubmit={({ permissions }) =>
              update.mutate({ id: member.id, permissions }, { onSuccess: () => setEditing(false) })
            }
          />
        </div>
      ) : null}

      {failureText ? (
        <Alert variant="destructive">
          <AlertDescription>{failureText}</AlertDescription>
        </Alert>
      ) : null}
    </li>
  )
}

/** The email's first letter in a circle, greyed for a disabled account. */
function MemberAvatar({ email, muted }: { email: string; muted: boolean }) {
  return (
    <span
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold uppercase',
        muted ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary',
      )}
      aria-hidden
    >
      {email.charAt(0)}
    </span>
  )
}
