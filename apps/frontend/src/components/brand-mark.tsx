import { PackageCheckIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** The OrderFlow mark: an icon tile and the name. `inverted` sits on the primary colour. */
export function BrandMark({ inverted = false, className }: { inverted?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold tracking-tight', className)}>
      <span
        className={cn(
          'flex size-8 items-center justify-center rounded-lg',
          inverted ? 'bg-primary-foreground/15 text-primary-foreground' : 'bg-primary text-primary-foreground',
        )}
        aria-hidden
      >
        <PackageCheckIcon className="size-4.5" />
      </span>
      <span dir="ltr">OrderFlow</span>
    </span>
  )
}
