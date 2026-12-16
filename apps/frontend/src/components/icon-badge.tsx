import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A round icon above a card title, in the primary colour or the destructive one. */
export function IconBadge({ children, tone = 'primary' }: { children: ReactNode; tone?: 'primary' | 'destructive' }) {
  return (
    <span
      className={cn(
        'mb-3 flex size-12 items-center justify-center rounded-full [&_svg]:size-6',
        tone === 'primary' ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive',
      )}
    >
      {children}
    </span>
  )
}
