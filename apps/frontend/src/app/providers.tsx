import { QueryClientProvider } from '@tanstack/react-query'
import { Direction } from 'radix-ui'
import { useEffect, type ReactNode } from 'react'
import { queryClient } from '@/lib/query-client'
import { directionFor, useUiStore } from '@/stores/ui-store'

export function AppProviders({ children }: { children: ReactNode }) {
  const locale = useUiStore((state) => state.locale)
  const direction = directionFor(locale)

  useEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = direction
  }, [direction, locale])

  return (
    <Direction.DirectionProvider dir={direction}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </Direction.DirectionProvider>
  )
}
