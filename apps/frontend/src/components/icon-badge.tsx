import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A round icon above a card title, in the primary, destructive, or success colour. */
export function IconBadge({ children, tone = 'primary' }: { children: ReactNode; tone?: 'primary' | 'destructive' | 'success' }) {
  return (
    <span
      className={cn(
        'mb-3 flex size-12 items-center justify-center rounded-full [&_svg]:size-6',
        tone === 'primary' && 'bg-primary/10 text-primary-text',
        tone === 'destructive' && 'bg-destructive/10 text-destructive',
        tone === 'success' && 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
      )}
    >
      {children}
    </span>
  )
}
