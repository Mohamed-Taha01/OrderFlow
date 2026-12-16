import { messages } from '@/lib/messages'
import { useUiStore } from '@/stores/ui-store'
import { Button } from '@/components/ui/button'
import { useApiHealth } from './use-api-health'

export function HomePage() {
  const locale = useUiStore((state) => state.locale)
  const setLocale = useUiStore((state) => state.setLocale)
  const copy = messages(locale)
  const health = useApiHealth()
  const apiUp = health.data?.status === 'ok'
  const status = health.isPending
    ? copy.apiChecking
    : apiUp
      ? copy.apiUp
      : copy.apiDown

  return (
    <main className="mx-auto flex min-h-svh max-w-3xl flex-col justify-center gap-8 px-6 py-16">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">OrderFlow</p>
        <Button
          variant="outline"
          type="button"
          onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
        >
          {copy.language}
        </Button>
      </div>
      <div className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight">{copy.title}</h1>
        <p className="text-lg text-muted-foreground">{copy.tagline}</p>
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {status}
      </p>
    </main>
  )
}
