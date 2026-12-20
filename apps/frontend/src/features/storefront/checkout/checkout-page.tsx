import { zodResolver } from '@hookform/resolvers/zod'
import { checkoutSchema, type CartChangedBody, type CartChangeReason } from '@orderflow/shared'
import { AlertCircleIcon, BanknoteIcon, Loader2Icon, ShieldCheckIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { type FieldPath, useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate } from 'react-router'
import type { z } from 'zod'
import { FormField } from '@/components/form-field'
import { PageError } from '@/components/page-state'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { useBottomBarSpace } from '@/lib/bottom-bar'
import { formatMoney, formatNumber } from '@/lib/format'
import { queryClient } from '@/lib/query-client'
import { storePath } from '@/lib/store-address'
import { useCartLines, useCartStore } from '@/stores/cart-store'
import { useUiStore, type Locale } from '@/stores/ui-store'
import { checkoutKeys, useCartQuote, usePlaceOrder } from './api'
import { CartSkeleton } from './cart-page'
import { CartLines } from './components/cart-lines'
import { CheckoutSteps } from './components/checkout-steps'
import { GovernorateSelect } from '@/components/governorate-select'
import { OrderSummary } from './components/order-summary'
import { saveLastOrder } from './last-order'
import { checkoutMessages, fieldError } from './messages'

/** The customer's part of the shared checkout schema: the same rules the API applies (FR-011). */
const formSchema = checkoutSchema.pick({ customer: true, notes: true })
type FormInput = z.input<typeof formSchema>
type FormOutput = z.output<typeof formSchema>

type SendError =
  | { kind: 'changed'; reasons: CartChangeReason[] }
  | { kind: 'too_many_orders' }
  | { kind: 'too_many_requests' }
  | { kind: 'failed' }

function isCartChanged(body: unknown): body is CartChangedBody {
  return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === 'cart_changed'
}

/**
 * Guest checkout (US2, US3): the customer's details, the summary from the
 * store's quote, and cash on delivery. The browser sends ids, quantities, and
 * the prices it showed; the store decides and refuses anything that changed
 * (research.md R8). What the customer typed is never cleared by an error.
 */
export function CheckoutPage({ slug, home }: { slug: string; home: string }) {
  const locale = useUiStore((state) => state.locale)
  const t = checkoutMessages(locale)
  const lines = useCartLines(slug)
  const ensureCheckoutKey = useCartStore((state) => state.ensureCheckoutKey)
  const clear = useCartStore((state) => state.clear)
  const quote = useCartQuote(slug, lines)
  const place = usePlaceOrder(slug)
  const navigate = useNavigate()
  const [placed, setPlaced] = useState(false)
  const [sendError, setSendError] = useState<SendError | null>(null)
  const noticeRef = useRef<HTMLDivElement>(null)
  useBottomBarSpace(quote.data !== undefined && lines.length > 0, 'lg')

  // A refusal shows in the summary, which on a phone is far from the button: bring it into view.
  useEffect(() => {
    if (sendError) noticeRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [sendError])

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      customer: { fullName: '', phone: '', governorate: '', area: '', street: '', landmark: '' },
      notes: '',
    },
  })
  const errors = form.formState.errors.customer

  useEffect(() => {
    document.title = t.checkoutTitle
  }, [t.checkoutTitle])

  // Sent: the cart is being emptied on the way to the confirmation.
  if (placed) return null
  if (lines.length === 0) return <Navigate to={storePath(home, 'cart')} replace />
  if (quote.isPending) return <CartSkeleton />
  if (quote.isError || !quote.data) return <PageError onRetry={() => void quote.refetch()} />

  const data = quote.data

  async function submit(values: FormOutput) {
    setSendError(null)
    const body = {
      checkoutKey: ensureCheckoutKey(slug),
      lines: data.lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity, unitPrice: line.unitPrice ?? '0.00' })),
      shippingFee: data.shippingFee,
      customer: values.customer,
      notes: values.notes,
    }
    try {
      // 201 and a repeated 200 are the same: the order exists (research.md R6).
      const confirmation = await place.mutateAsync(body)
      setPlaced(true)
      saveLastOrder(slug, confirmation)
      navigate(storePath(home, 'order-placed'), { replace: true })
      clear(slug)
    } catch (error) {
      if (!(error instanceof ApiError)) return setSendError({ kind: 'failed' })
      if (error.status === 409 && isCartChanged(error.body)) {
        queryClient.setQueryData(checkoutKeys.quote(slug, lines), error.body.quote)
        return setSendError({ kind: 'changed', reasons: error.body.reasons })
      }
      if (error.status === 400) {
        const fields = (error.body as { fields?: Record<string, string> } | undefined)?.fields ?? {}
        let onForm = false
        for (const [path, code] of Object.entries(fields)) {
          if (path.startsWith('customer.') || path === 'notes') {
            form.setError(path as FieldPath<FormInput>, { message: code })
            onForm = true
          }
        }
        if (!onForm) {
          void quote.refetch()
          setSendError({ kind: 'failed' })
        }
        return
      }
      if (error.status === 429) {
        const code = (error.body as { code?: string } | undefined)?.code
        return setSendError({ kind: code === 'too_many_orders' ? 'too_many_orders' : 'too_many_requests' })
      }
      setSendError({ kind: 'failed' })
    }
  }

  const sending = form.formState.isSubmitting || place.isPending
  const err = (code: string | undefined) => fieldError(t, code)

  const pieces = data.lines.reduce((sum, line) => sum + line.quantity, 0)
  const invalid = form.formState.submitCount > 0 && Object.keys(form.formState.errors).length > 0

  return (
    <div className="grid gap-6">
      <CheckoutSteps current={1} locale={locale} t={t} />
      <form className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start" noValidate onSubmit={form.handleSubmit(submit)}>
        <div className="grid gap-5">
          <h1 className="text-2xl font-semibold tracking-tight">{t.checkoutTitle}</h1>

          <fieldset className={SECTION} disabled={sending}>
            <SectionTitle step={1} title={t.contact} hint={t.contactHint} locale={locale} />
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                id="fullName"
                label={t.fullName}
                autoComplete="name"
                placeholder={t.placeholders.fullName}
                className="h-10"
                error={err(errors?.fullName?.message)}
                {...form.register('customer.fullName')}
              />
              <FormField
                id="phone"
                label={t.phone}
                hint={t.phoneHint}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                className="h-10 text-start"
                error={err(errors?.phone?.message)}
                {...form.register('customer.phone')}
              />
            </div>
          </fieldset>

          <fieldset className={SECTION} disabled={sending}>
            <SectionTitle step={2} title={t.address} hint={t.addressHint} locale={locale} />
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <GovernorateSelect
                id="governorate"
                label={t.governorate}
                placeholder={t.chooseGovernorate}
                locale={locale}
                error={err(errors?.governorate?.message)}
                {...form.register('customer.governorate')}
              />
              <FormField id="area" label={t.area} placeholder={t.placeholders.area} className="h-10" error={err(errors?.area?.message)} {...form.register('customer.area')} />
            </div>
            <FormField
              id="street"
              label={t.street}
              autoComplete="street-address"
              placeholder={t.placeholders.street}
              className="h-10"
              error={err(errors?.street?.message)}
              {...form.register('customer.street')}
            />
            <FormField
              id="landmark"
              label={t.landmark}
              placeholder={t.placeholders.landmark}
              className="h-10"
              error={err(errors?.landmark?.message)}
              {...form.register('customer.landmark')}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="notes">{t.notes}</Label>
              <textarea
                id="notes"
                rows={3}
                placeholder={t.placeholders.notes}
                aria-invalid={form.formState.errors.notes ? true : undefined}
                className="w-full min-w-0 resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"
                {...form.register('notes')}
              />
              {form.formState.errors.notes ? (
                <p className="text-sm text-destructive">{err(form.formState.errors.notes.message)}</p>
              ) : null}
            </div>
          </fieldset>

          <section className={SECTION}>
            <SectionTitle step={3} title={t.payment} locale={locale} as="h2" />
            <div className="flex items-center gap-3 rounded-xl border-2 border-primary bg-primary/5 p-4">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-primary" aria-hidden>
                <span className="size-2.5 rounded-full bg-primary" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t.cashOnDelivery}</p>
                <p className="text-sm text-muted-foreground">{t.cashOnDeliveryHint}</p>
              </div>
              <BanknoteIcon className="size-6 shrink-0 text-primary-text" aria-hidden />
            </div>
          </section>
        </div>

        <aside
          id="order-summary"
          className="grid scroll-mt-28 gap-4 rounded-2xl border bg-card p-5 shadow-xs lg:sticky lg:top-28"
          aria-label={t.summary}
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">{t.summary}</h2>
            <Link to={storePath(home, 'cart')} className="text-sm font-medium text-primary-text hover:underline">
              {t.editCart}
            </Link>
          </div>
          {sendError ? (
            <div ref={noticeRef} className="scroll-mt-28">
              <SendErrorNotice error={sendError} t={t} />
            </div>
          ) : null}
          <CartLines lines={data.lines} home={home} locale={locale} t={t} />
          <OrderSummary totals={data} pieces={pieces} locale={locale} t={t} />
          {/* Below the two-column layout this is a bar fixed at the bottom of the screen. */}
          <div className="grid gap-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:border-t max-lg:bg-background/95 max-lg:px-4 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.18)] max-lg:backdrop-blur-md">
            {invalid ? (
              <p className="flex items-center gap-2 text-sm text-destructive max-lg:order-first max-lg:text-xs" role="alert">
                <AlertCircleIcon className="size-4 shrink-0" aria-hidden />
                {t.fixFields}
              </p>
            ) : null}
            <div className="flex items-center gap-3">
              <div className="grid shrink-0 lg:hidden">
                <span className="text-lg leading-tight font-bold text-primary-text tabular-nums" aria-hidden>
                  {formatMoney(data.total, locale)}
                </span>
                <a href="#order-summary" className="text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
                  {t.showSummary}
                </a>
              </div>
              <Button type="submit" size="lg" className="h-12 min-w-0 flex-1 text-base" disabled={sending || !data.ready}>
                {sending ? (
                  <>
                    <Loader2Icon className="animate-spin" aria-hidden />
                    {t.placing}
                  </>
                ) : (
                  t.placeOrder
                )}
              </Button>
            </div>
          </div>
          {data.ready ? null : (
            <Button asChild variant="outline">
              <Link to={storePath(home, 'cart')}>{t.backToCart}</Link>
            </Button>
          )}
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t.payNothingNow}
          </p>
        </aside>
      </form>
    </div>
  )
}

const SECTION = 'grid min-w-0 gap-4 rounded-2xl border bg-card p-5 shadow-xs sm:p-6'

/**
 * A numbered section heading. In a fieldset the legend names the group for
 * screen readers and the visible heading is hidden from them: a legend laid
 * out inside a grid shifts the first row.
 */
function SectionTitle({
  step,
  title,
  hint,
  locale,
  as = 'legend',
}: {
  step: number
  title: string
  hint?: string
  locale: Locale
  as?: 'legend' | 'h2'
}) {
  const number = (
    <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-sm text-primary-text tabular-nums" aria-hidden>
      {formatNumber(step, locale)}
    </span>
  )
  const heading = (
    <div className="flex items-center gap-3 font-semibold">
      {number}
      {title}
    </div>
  )
  const note = hint ? <p className="-mt-2 ps-10 text-sm text-muted-foreground">{hint}</p> : null
  if (as === 'h2') {
    return (
      <>
        <h2 className="flex items-center gap-3 font-semibold">
          {number}
          {title}
        </h2>
        {note}
      </>
    )
  }
  return (
    <>
      <legend className="sr-only">{title}</legend>
      <div aria-hidden>{heading}</div>
      {note}
    </>
  )
}

function SendErrorNotice({ error, t }: { error: SendError; t: ReturnType<typeof checkoutMessages> }) {
  if (error.kind === 'changed') {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon aria-hidden />
        <AlertTitle>{t.changed.title}</AlertTitle>
        <AlertDescription>
          <ul className="list-disc ps-4">
            {error.reasons.map((reason) => (
              <li key={reason}>{t.changed[reason]}</li>
            ))}
          </ul>
          <p>{t.changed.hint}</p>
        </AlertDescription>
      </Alert>
    )
  }
  const text = error.kind === 'too_many_orders' ? t.tooManyOrders : error.kind === 'too_many_requests' ? t.tooManyRequests : t.sendFailed
  return (
    <Alert variant="destructive">
      <AlertCircleIcon aria-hidden />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  )
}
