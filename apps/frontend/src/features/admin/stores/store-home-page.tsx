import type { Me } from '@orderflow/shared'
import type { LucideIcon } from 'lucide-react'
import {
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  HashIcon,
  PackagePlusIcon,
  ShieldCheckIcon,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { messages } from '@/lib/messages'
import { storefrontAddress } from '@/lib/store-address'
import { useUiStore } from '@/stores/ui-store'
import { storeMessages } from './messages'

/** Where the owner lands after creating the store (scenario 14). */
export function StoreHomePage({ membership }: { membership: NonNullable<Me['membership']> }) {
  const locale = useUiStore((state) => state.locale)
  const t = storeMessages(locale).home
  const common = messages(locale)
  const address = storefrontAddress(membership.slug)
  const [copied, setCopied] = useState(false)

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.protocol}//${address}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard (an insecure origin or a refusal): the address stays on screen to copy by hand.
    }
  }

  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <p className="text-sm text-muted-foreground">{t.welcome}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{membership.storeName}</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <InfoCard icon={GlobeIcon} label={t.address} className="md:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-base font-medium">
              <bdi dir="ltr">{address}</bdi>
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void copyAddress()}>
                {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
                <span aria-live="polite">{copied ? t.copied : t.copy}</span>
              </Button>
              <Button size="sm" asChild>
                <a href={`${window.location.protocol}//${address}`} target="_blank" rel="noreferrer">
                  {t.open}
                  <ArrowUpRightIcon className="rtl:-scale-x-100" aria-hidden />
                </a>
              </Button>
            </div>
          </div>
        </InfoCard>
        <InfoCard icon={HashIcon} label={t.code} className="md:col-span-1">
          <p className="font-mono text-2xl font-semibold tracking-widest">
            <bdi dir="ltr">{membership.storeCode}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">{t.codeHint}</p>
        </InfoCard>
        <InfoCard icon={ShieldCheckIcon} label={t.role} className="md:col-span-2">
          <p className="text-lg font-semibold">{membership.isOwner ? common.owner : common.member}</p>
          <p className="text-xs text-muted-foreground">
            {membership.isOwner ? t.ownerHint : t.memberHint}
          </p>
        </InfoCard>
      </div>

      <div className="flex items-start gap-4 rounded-xl border border-dashed bg-accent/40 p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <PackagePlusIcon className="size-5" aria-hidden />
        </span>
        <div className="grid gap-1">
          <h2 className="font-semibold">{t.nextTitle}</h2>
          <p className="text-sm text-muted-foreground">{t.next}</p>
        </div>
      </div>
    </div>
  )
}

function InfoCard({
  icon: Icon,
  label,
  className,
  children,
}: {
  icon: LucideIcon
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <Card className={className}>
      <CardContent className="grid gap-2">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon className="size-4" aria-hidden />
          {label}
        </p>
        {children}
      </CardContent>
    </Card>
  )
}
