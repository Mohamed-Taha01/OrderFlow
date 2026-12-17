import { FileQuestionIcon, PackageXIcon, ShoppingBagIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { IconBadge } from '@/components/icon-badge'
import { PageError } from '@/components/page-state'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { useUiStore } from '@/stores/ui-store'
import { catalogMessages } from '../messages'

/** A centered message with an icon, and an optional way out (FR-022). */
export function Notice({
  icon,
  title,
  hint,
  tone = 'primary',
  level = 1,
  children,
}: {
  icon: ReactNode
  title: string
  hint?: string
  tone?: 'primary' | 'destructive'
  /** 2 inside a page that already has its own title. */
  level?: 1 | 2
  children?: ReactNode
}) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return (
    <div className="mx-auto grid max-w-md justify-items-center px-4 py-20 text-center">
      <IconBadge tone={tone}>{icon}</IconBadge>
      <Heading className="text-xl font-semibold tracking-tight">{title}</Heading>
      {hint ? <p className="mt-2 leading-relaxed text-muted-foreground">{hint}</p> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  )
}

/** A product that is missing, archived, not for sale, or another store's (US5). */
export function ProductNotFound({ home }: { home: string }) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  return (
    <Notice icon={<PackageXIcon aria-hidden />} title={t.productNotFound} hint={t.productNotFoundHint} tone="destructive">
      <Button asChild variant="outline">
        <Link to={home}>{t.backToStore}</Link>
      </Button>
    </Notice>
  )
}

/** Any path the storefront does not have. */
export function PageNotFound({ home }: { home: string }) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  return (
    <Notice icon={<FileQuestionIcon aria-hidden />} title={t.pageNotFound} hint={t.pageNotFoundHint} tone="destructive">
      <Button asChild variant="outline">
        <Link to={home}>{t.backToStore}</Link>
      </Button>
    </Notice>
  )
}

/** A store with nothing for sale yet: its identity, and no error (US1 scenario 8). */
export function ComingSoon() {
  const t = catalogMessages(useUiStore((state) => state.locale))
  return <Notice icon={<ShoppingBagIcon aria-hidden />} title={t.comingSoon} />
}

/** A failed load: the retry, or the rate-limit text when the API asks to slow down. */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = catalogMessages(useUiStore((state) => state.locale))
  if (error instanceof ApiError && error.status === 429) {
    return (
      <div role="alert" className="py-16 text-center text-sm text-muted-foreground">
        {t.tooManyRequests}
      </div>
    )
  }
  return <PageError onRetry={onRetry} />
}
