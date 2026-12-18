import { zodResolver } from '@hookform/resolvers/zod';
import {
  MANUAL_SOURCES,
  type OrderDetail,
  type VariantPick,
} from '@orderflow/shared';
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ListIcon,
  MapPinIcon,
  UserIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import {
  type FieldPath,
  type Resolver,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form';
import { Navigate, useNavigate, useParams } from 'react-router';
import { selectClass, textareaClass } from '@/components/field-styles';
import { FormField } from '@/components/form-field';
import { GovernorateSelect } from '@/components/governorate-select';
import { PageHeader } from '@/components/page-header';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { useUiStore } from '@/stores/ui-store';
import {
  orderKeys,
  useCreateOrder,
  useEditOrder,
  useOrder,
  useOrderQuote,
} from './api';
import { CustomerLookup } from './components/customer-lookup';
import { OrderLinesEditor } from './components/order-lines-editor';
import { OrderTotals } from './components/order-totals';
import { VariantPicker } from './components/variant-picker';
import { orderCodeMessage, orderMessages } from './messages';
import {
  displaysOf,
  editFormSchema,
  emptyForm,
  formOf,
  type LineDisplay,
  missingOf,
  type OrderFormInput,
  type OrderFormOutput,
  orderFormSchema,
  quoteBodyOf,
} from './order-form-model';

/** Waits until typing pauses, so the totals preview is not asked on each keystroke. */
function useSettled<T>(value: T, ms = 300): T {
  const key = JSON.stringify(value);
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(JSON.parse(key) as T), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return settled;
}

function Block({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof UserIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-0 py-0">
      <fieldset className="contents">
        <legend className="sr-only">{title}</legend>
        <div className="flex items-center gap-3 border-b px-5 py-4" aria-hidden>
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          <span className="text-base font-semibold">{title}</span>
        </div>
        <CardContent className="grid gap-4 px-5 py-5">{children}</CardContent>
      </fieldset>
    </Card>
  );
}

/** `/orders/new`: a manual order (US3, US4). `canLookup`: the member has `customers.read`. */
export function NewOrderPage({ canLookup = false }: { canLookup?: boolean }) {
  return <OrderForm order={null} canLookup={canLookup} />;
}

/** `/orders/:id/edit`: correct an order before confirmation (US5). */
export function EditOrderPage({ canLookup = false }: { canLookup?: boolean }) {
  const { id = '' } = useParams();
  const order = useOrder(id);
  if (order.isPending) return <PageLoading />;
  if (order.isError) return <PageError onRetry={() => void order.refetch()} />;
  if (!order.data.editable) return <Navigate to={`/orders/${id}`} replace />;
  return (
    <OrderForm key={order.data.id} order={order.data} canLookup={canLookup} />
  );
}

/**
 * The manual order form (FR-012–FR-019, FR-026–FR-031). It shows what is
 * still missing as the moderator types, and the totals from the store's
 * quote. Saving with something missing keeps a draft; the store decides.
 */
function OrderForm({
  order,
  canLookup,
}: {
  order: OrderDetail | null;
  canLookup: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const navigate = useNavigate();
  const editing = order !== null;
  const [creationKey] = useState(() => crypto.randomUUID());
  const [displays, setDisplays] = useState<Map<string, LineDisplay>>(() =>
    order ? displaysOf(order) : new Map(),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const create = useCreateOrder();
  const edit = useEditOrder(order?.id ?? '');

  const form = useForm<OrderFormInput, unknown, OrderFormOutput>({
    resolver: zodResolver(
      editing ? editFormSchema : orderFormSchema,
    ) as Resolver<OrderFormInput, unknown, OrderFormOutput>,
    defaultValues: order ? formOf(order) : emptyForm,
  });
  const lines = useFieldArray({
    control: form.control,
    name: 'lines',
    keyName: 'key',
  });
  const values = useWatch({ control: form.control }) as OrderFormInput;
  const missing = missingOf(values);
  const quoteBody = useSettled(quoteBodyOf(values));
  const quote = useOrderQuote(quoteBody ?? { lines: [] }, quoteBody !== null);
  const errors = form.formState.errors;
  const message = (code: string | undefined) =>
    code ? orderCodeMessage(locale, code) : undefined;

  function pick(variant: VariantPick) {
    setDisplays((current) =>
      new Map(current).set(variant.id, {
        productName: variant.productName,
        sku: variant.sku,
        size: variant.size,
        color: variant.color,
      }),
    );
    // The same variant at the catalog price is one line: add to its quantity.
    const same = (form.getValues('lines') ?? []).findIndex(
      (line) => line.variantId === variant.id && line.unitPrice === null,
    );
    if (same >= 0) {
      const quantity = Number(form.getValues(`lines.${same}.quantity`)) || 0;
      form.setValue(`lines.${same}.quantity`, quantity + 1, {
        shouldDirty: true,
      });
      return;
    }
    lines.append({
      id: null,
      variantId: variant.id,
      quantity: 1,
      unitPrice: null,
      priceReason: null,
    });
  }

  async function submit(output: OrderFormOutput) {
    setFormError(null);
    setStale(false);
    try {
      const saved = order
        ? await edit.mutateAsync({
            expectedUpdatedAt: order.updatedAt,
            customer: output.customer,
            notes: output.notes,
            lines: output.lines,
          })
        : await create.mutateAsync({
            creationKey,
            ...output,
            lines: output.lines.map((line) => ({
              variantId: line.variantId,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              priceReason: line.priceReason,
            })),
          });
      navigate(`/orders/${saved.id}`);
    } catch (error) {
      if (!(error instanceof ApiError))
        return setFormError(orderCodeMessage(locale, undefined));
      const body = error.body as
        | {
            code?: string;
            fields?: Record<string, string>;
            order?: OrderDetail;
          }
        | undefined;
      if (body?.code === 'order_stale' && body.order) {
        // Someone saved first: show their version and let this person look again (research.md R6).
        queryClient.setQueryData(orderKeys.detail(body.order.id), body.order);
        setDisplays(displaysOf(body.order));
        form.reset(formOf(body.order));
        setStale(true);
        return;
      }
      const fields = Object.entries(body?.fields ?? {}).filter(([path]) =>
        /^(source|notes|customer\.\w+|lines\.\d+\.\w+)$/.test(path),
      );
      for (const [path, code] of fields)
        form.setError(path as FieldPath<OrderFormInput>, { message: code });
      if (fields.length === 0 || error.status !== 400)
        setFormError(orderCodeMessage(locale, body?.code));
    }
  }

  const saving = form.formState.isSubmitting;
  const quoted = quoteBody === null ? [] : (quote.data?.lines ?? []);

  return (
    <form
      className="grid gap-6 *:min-w-0"
      noValidate
      onSubmit={form.handleSubmit(submit)}
    >
      <PageHeader
        back={
          order
            ? { to: `/orders/${order.id}`, label: order.orderNumber }
            : { to: '/orders', label: t.common.back }
        }
        title={order ? t.form.editTitle(order.orderNumber) : t.form.newTitle}
        meta={
          order ? (
            <Badge variant="outline">{t.statuses[order.orderStatus]}</Badge>
          ) : null
        }
      />

      {stale ? (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden />
          <AlertDescription>{t.form.stale}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <fieldset
          className="grid content-start gap-6 *:min-w-0"
          disabled={saving}
        >
          <Block icon={UserIcon} title={t.form.customer}>
            {editing ? (
              <p className="text-sm">
                <span className="text-muted-foreground">{t.form.source}: </span>
                {t.sources[order.source]}
              </p>
            ) : (
              <div className="grid gap-1.5">
                <Label htmlFor="order-source">{t.form.source}</Label>
                <select
                  id="order-source"
                  className={selectClass}
                  aria-invalid={errors.source ? true : undefined}
                  aria-describedby={
                    errors.source ? 'order-source-error' : undefined
                  }
                  {...form.register('source')}
                >
                  <option value="">{t.form.sourcePlaceholder}</option>
                  {MANUAL_SOURCES.map((source) => (
                    <option key={source} value={source}>
                      {t.sources[source]}
                    </option>
                  ))}
                </select>
                {errors.source ? (
                  <p
                    id="order-source-error"
                    className="text-sm text-destructive"
                  >
                    {message(errors.source.message)}
                  </p>
                ) : null}
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <FormField
                  id="order-phone"
                  label={t.form.phone}
                  inputMode="tel"
                  dir="ltr"
                  autoComplete="off"
                  error={message(errors.customer?.phone?.message)}
                  {...form.register('customer.phone')}
                />
                {canLookup ? (
                  <CustomerLookup
                    phone={values.customer?.phone ?? ''}
                    onUseName={(name) =>
                      form.setValue('customer.fullName', name, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                ) : null}
              </div>
              <FormField
                id="order-name"
                label={t.form.fullName}
                autoComplete="off"
                error={message(errors.customer?.fullName?.message)}
                {...form.register('customer.fullName')}
              />
            </div>
          </Block>

          <Block icon={MapPinIcon} title={t.form.address}>
            <GovernorateSelect
              id="order-governorate"
              label={t.form.governorate}
              placeholder={t.form.governoratePlaceholder}
              locale={locale}
              error={message(errors.customer?.governorate?.message)}
              {...form.register('customer.governorate')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="order-area"
                label={t.form.area}
                error={message(errors.customer?.area?.message)}
                {...form.register('customer.area')}
              />
              <FormField
                id="order-street"
                label={t.form.street}
                error={message(errors.customer?.street?.message)}
                {...form.register('customer.street')}
              />
            </div>
            <FormField
              id="order-landmark"
              label={t.form.landmark}
              error={message(errors.customer?.landmark?.message)}
              {...form.register('customer.landmark')}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="order-notes">{t.form.notes}</Label>
              <textarea
                id="order-notes"
                className={textareaClass}
                {...form.register('notes')}
              />
              {errors.notes ? (
                <p className="text-sm text-destructive">
                  {message(errors.notes.message)}
                </p>
              ) : null}
            </div>
          </Block>

          <Block icon={ListIcon} title={t.form.lines}>
            <VariantPicker onPick={pick} />
            <OrderLinesEditor
              form={form}
              fields={lines.fields}
              displays={displays}
              quoted={quoted}
              onRemove={(index) => lines.remove(index)}
            />
            {errors.lines?.message ? (
              <p className="text-sm text-destructive">
                {message(errors.lines.message)}
              </p>
            ) : null}
          </Block>
        </fieldset>

        <aside className="grid content-start gap-4 lg:sticky lg:top-4">
          <OrderTotals
            quote={quoteBody === null ? undefined : quote.data}
            loading={quote.isFetching}
          />
          {missing.length > 0 ? (
            <section
              aria-label={t.form.missingTitle}
              className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 text-sm"
            >
              <p className="flex items-center gap-2 font-medium">
                <CircleAlertIcon
                  className="size-4 text-amber-600"
                  aria-hidden
                />
                {t.form.missingTitle}
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {missing.map((field) => (
                  <li key={field}>
                    <Badge variant="outline">{t.missing[field]}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4 text-sm">
              <CircleCheckIcon
                className="size-4 text-emerald-600"
                aria-hidden
              />
              {t.form.completeNote}
            </p>
          )}
          {formError ? (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" size="lg" disabled={saving}>
            {saving
              ? t.common.saving
              : missing.length > 0 &&
                  order?.orderStatus !== 'AwaitingConfirmation'
                ? t.form.saveDraft
                : t.form.saveOrder}
          </Button>
        </aside>
      </div>
    </form>
  );
}
