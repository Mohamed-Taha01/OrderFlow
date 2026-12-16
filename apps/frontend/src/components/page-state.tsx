import { AlertCircleIcon, Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { messages } from '@/lib/messages'
import { useUiStore } from '@/stores/ui-store'

/** The loading state every admin screen shows while its data arrives. */
export function PageLoading() {
  const copy = messages(useUiStore((state) => state.locale))
  return (
    <div
      className="flex min-h-48 items-center justify-center gap-2 text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      <Loader2Icon className="size-4 animate-spin" aria-hidden />
      <span className="text-sm">{copy.loading}</span>
    </div>
  )
}

/** The error state, with a retry. */
export function PageError({ onRetry }: { onRetry: () => void }) {
  const copy = messages(useUiStore((state) => state.locale))
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3" role="alert">
      <span className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertCircleIcon className="size-5" aria-hidden />
      </span>
      <p className="text-sm">{copy.loadFailed}</p>
      <Button type="button" variant="outline" onClick={onRetry}>
        {copy.retry}
      </Button>
    </div>
  )
}
