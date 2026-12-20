import { zodResolver } from '@hookform/resolvers/zod'
import {
  governorateName,
  type TrackingLineView,
  type TrackingLookup,
  type TrackingLookupInput,
  trackingLookupSchema,
  type TrackingView,
} from '@orderflow/shared'
import { CircleAlertIcon, Loader2Icon, PackageSearchIcon, TruckIcon } from 'lucide-react'
import { useEffect, useId } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'
import { FormField } from '@/components/form-field'
import { IconBadge } from '@/components/icon-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { errorCode } from '@/lib/error-messages'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { useUiStore } from '@/stores/ui-store'
import { useTrackOrder } from './api'
import { trackingMessages } from './messages'

/**
 * Order tracking (plan.md §6.6, §12.5): the public order number and the
 * phone find the order; the answer is its label, the lines still in
 * preparation, and each shipment with its courier and tracking number.
 * Every miss reads alike, so the page never tells whether a number exists
 * (specs/010-shipping-tracking research.md R11, R13).
 */
export function TrackingPage({ slug, home }: { slug: string; home: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = trackingMessages(locale)
  const id = useId()
  const [search] = useSearchParams()
  const track = useTrackOrder(slug)
  const form = useForm<TrackingLookupInput, unknown, TrackingLookup>({
    resolver: zodResolver(trackingLookupSchema),
    defaultValues: { orderNumber: search.get('number') ?? '', phone: '' },
  })
  const errors = form.formState.errors
  const fieldText = (code: string | undefined) =>
    code === 'too_long' ? t.tooLong : code ? t.required : undefined

  useEffect(() => {
    document.title = t.title
  }, [t.title])

  const failure = track.isError
    ? ((code) => (code === 'order_not_found' ? t.notFound : code === 'too_many_requests' ? t.tooMany : t.failed))(
        errorCode(track.error),
      )
    : null

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <section className="grid gap-5 rounded-2xl border bg-card p-5 shadow-xs sm:p-7">
        <div className="grid justify-items-center gap-2 text-center">
          <IconBadge>
            <PackageSearchIcon aria-hidden />
          </IconBadge>
          <h1 className="text-2xl font-bold tracking-tight">{t.title}</h1>
          <p className="text-sm text-muted-foreground">{t.hint}</p>
        </div>
        <form
          noValidate
          aria-label={t.title}
          className="grid gap-4"
          onSubmit={(event) =>
            void form.handleSubmit((values) => {
              track.reset()
              track.mutate(values)
            })(event)
          }
        >
          <FormField
            id={`${id}-number`}
            label={t.orderNumber}
            hint={t.orderNumberHint}
            dir="ltr"
            autoComplete="off"
            autoCapitalize="characters"
            error={fieldText(errors.orderNumber?.message)}
            {...form.register('orderNumber')}
          />
          <FormField
            id={`${id}-phone`}
            label={t.phone}
            hint={t.phoneHint}
            dir="ltr"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            error={fieldText(errors.phone?.message)}
            {...form.register('phone')}
          />
          {failure ? (
            <Alert variant="destructive" role="alert">
              <CircleAlertIcon aria-hidden />
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" size="lg" disabled={track.isPending}>
            {track.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {track.isPending ? t.searching : t.submit}
          </Button>
        </form>
      </section>

      {track.data ? <TrackingResult view={track.data} /> : null}

      <Button asChild variant="outline" className="justify-self-center">
        <Link to={home}>{t.backToStore}</Link>
      </Button>
    </div>
  )
}

function TrackingResult({ view }: { view: TrackingView }) {
  const locale = useUiStore((state) => state.locale)
  const t = trackingMessages(locale)
  const money = (amount: string) => formatMoney(amount, locale)
  const governorate = view.governorate ? (governorateName(view.governorate, locale) ?? view.governorate) : null

  return (
    <section aria-label={t.status} className="grid gap-5 rounded-2xl border bg-card p-5 shadow-xs sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-lg font-semibold tracking-wider" dir="ltr">
          {view.orderNumber}
        </span>
        <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary-text" data-testid="label">
          {t.labels[view.label]}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">{t.orderDate}</dt>
          <dd>{formatDateTime(view.createdAt, locale)}</dd>
        </div>
        {governorate ? (
          <div>
            <dt className="text-muted-foreground">{t.governorate}</dt>
            <dd>{governorate}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted-foreground">{t.phoneShown}</dt>
          <dd dir="ltr" className="text-start">
            {view.maskedPhone}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t.total}</dt>
          <dd>{money(view.total)}</dd>
        </div>
        {view.deposit ? (
          <div>
            <dt className="text-muted-foreground">{t.deposit}</dt>
            <dd>{money(view.deposit)}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted-foreground">{t.balanceDue}</dt>
          <dd className="font-semibold">{money(view.balanceDue)}</dd>
        </div>
      </dl>

      {view.preparing.length > 0 ? (
        <div className="grid gap-2">
          <h2 className="font-semibold">{t.preparing}</h2>
          <Lines lines={view.preparing} label={t.preparing} />
        </div>
      ) : null}

      {view.shipments.length > 0 ? (
        <div className="grid gap-3">
          <h2 className="font-semibold">{t.shipped}</h2>
          {view.shipments.map((shipment, index) => (
            <article
              key={index}
              aria-label={t.shipment(formatNumber(index + 1, locale))}
              className="grid gap-2 rounded-xl border p-4"
            >
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <TruckIcon className="size-4 text-muted-foreground" aria-hidden />
                <span>
                  {t.courier}: {shipment.courier}
                </span>
                {shipment.trackingNumber ? (
                  <span>
                    {t.trackingNumber}: <span dir="ltr">{shipment.trackingNumber}</span>
                  </span>
                ) : null}
              </p>
              <Lines lines={shipment.lines} label={t.shipment(formatNumber(index + 1, locale))} />
            </article>
          ))}
        </div>
      ) : null}
    </section>
  )
}

/** Lines as the customer sees them: no status, no hold, no stock word (§6.6). */
function Lines({ lines, label }: { lines: TrackingLineView[]; label: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = trackingMessages(locale)
  return (
    <ul aria-label={label} className="grid gap-1.5 text-sm">
      {lines.map((line, index) => {
        const variant = [line.size, line.color].filter(Boolean).join(' / ')
        return (
          <li key={index} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {line.productName}
              {variant ? <span className="ms-2 text-muted-foreground">{variant}</span> : null}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {t.quantity(formatNumber(line.quantity, locale))} · {formatMoney(line.unitPrice, locale)}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
