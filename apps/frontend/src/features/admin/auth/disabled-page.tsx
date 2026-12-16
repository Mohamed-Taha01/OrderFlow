import { BanIcon } from 'lucide-react'
import { IconBadge } from '@/components/icon-badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useUiStore } from '@/stores/ui-store'
import { authMessages } from './messages'

/** FR-020: a disabled member, or a member of a disabled store, reaches no admin page. */
export function DisabledPage() {
  const t = authMessages(useUiStore((state) => state.locale)).disabled
  return (
    <Card>
      <CardHeader>
        <IconBadge tone="destructive">
          <BanIcon aria-hidden />
        </IconBadge>
        <CardTitle>
          <h1>{t.title}</h1>
        </CardTitle>
        <CardDescription>{t.description}</CardDescription>
      </CardHeader>
    </Card>
  )
}
