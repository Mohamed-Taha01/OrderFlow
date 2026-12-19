import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AdjustHeldLineBody,
  type AdjustHeldLineInput,
  adjustHeldLineSchema,
  type CancelHeldLineBody,
  type CancelHeldLineInput,
  cancelHeldLineSchema,
  DEPOSIT_DISPOSITIONS,
  type DiscrepancyView,
  type LineAction,
  type PartialShipmentBody,
  type PartialShipmentInput,
  partialShipmentSchema,
  type PreparationActionResult,
  type PreparationOutcome,
  type StockView,
} from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { type FieldPath, type FieldValues, type UseFormReturn, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { errorCode, errorFields } from '@/lib/error-messages';
import { formatDateTime, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useAdjustLine, useAgreePartial, useCancelLine, useReturnLine } from '../api';
import { fulfillmentCodeMessage, fulfillmentMessages } from '../messages';

type Choice = Extract<LineAction, 'return' | 'adjust' | 'agreePartial' | 'cancelLine'>;
const CHOICES: readonly Choice[] = ['return', 'adjust', 'agreePartial', 'cancelLine'];

/**
 * Week 9 US1: a line's stock-discrepancy case (specs/009-fulfillment-close).
 * It shows the case and, while it is open, the variant's balance. A member
 * the rules allow picks one decision; each decision has its own form, built
 * from the shared schema. The server decides; a refusal shows as it answers.
 */
export function ResolveLinePanel({
  orderId,
  lineId,
  found,
  stock,
  allowed,
  lastLine,
  depositReceived,
  cancelledOrder,
  held,
  onOutcome,
}: {
  orderId: string;
  lineId: string;
  found: DiscrepancyView;
  stock: StockView | null;
  allowed: ReadonlySet<LineAction>;
  /** Cancelling this line cancels the order (§8). */
  lastLine: boolean;
  depositReceived: boolean;
  /** The order was cancelled with the case still open: adjust or close only. */
  cancelledOrder: boolean;
  /** The line is still Held: after a partial shipment it waits for a return or a cancellation. */
  held: boolean;
  onOutcome?: (outcome: PreparationOutcome) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const choices = CHOICES.filter((choice) => allowed.has(choice));
  const [choice, setChoice] = useState<Choice | null>(null);
  const picked = choice && choices.includes(choice) ? choice : (choices[0] ?? null);
  const id = useId();
  const open = found.status === 'Open';
  const label = (value: Choice) =>
    value === 'cancelLine' && cancelledOrder ? t.resolve.closeCase : t.resolve.choices[value];

  return (
    <div
      className={
        open
          ? 'grid gap-3 rounded-lg bg-destructive/5 p-3 text-sm ring-1 ring-destructive/20'
          : 'grid gap-3 rounded-lg bg-muted/50 p-3 text-sm ring-1 ring-foreground/10'
      }
    >
      <div className="grid gap-1">
        <p className={open ? 'font-medium text-destructive' : 'font-medium'}>
          {open ? t.preparation.discrepancy : t.resolve.closedCase}
        </p>
        <p>
          {t.preparation.expected} {formatNumber(found.expectedQuantity, locale)} · {t.preparation.actual}{' '}
          {formatNumber(found.actualQuantity, locale)}
        </p>
        <p>
          {t.preparation.reason}: {found.reason}
        </p>
        <p className="text-muted-foreground">
          <span dir="ltr">{t.preparation.by(found.reportedBy.email)}</span> ·{' '}
          {formatDateTime(found.reportedAt, locale)}
        </p>
        {found.resolution ? (
          <p>
            <span className="font-medium">{t.resolve.resolved(t.resolutions[found.resolution])}</span>
            {found.resolvedBy ? (
              <>
                {' '}
                · <span dir="ltr">{t.preparation.by(found.resolvedBy.email)}</span>
              </>
            ) : null}
            {found.resolvedAt ? ` · ${formatDateTime(found.resolvedAt, locale)}` : null}
          </p>
        ) : null}
        {found.note ? <p>{found.note}</p> : null}
        {found.resolution === 'PartialShipment' && held ? (
          <p className="text-muted-foreground">{t.resolve.afterPartial}</p>
        ) : null}
        {cancelledOrder && open ? <p className="text-muted-foreground">{t.resolve.cancelledOrder}</p> : null}
      </div>

      {stock ? <StockFacts stock={stock} /> : null}

      {picked ? (
        <div className="grid gap-3">
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-medium">{t.resolve.title}</legend>
            {choices.map((value) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-choice`}
                  value={value}
                  checked={picked === value}
                  onChange={() => setChoice(value)}
                  className="size-4 accent-primary"
                />
                {label(value)}
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">{t.resolve.hints[picked]}</p>
          {picked === 'return' ? <ReturnForm key="return" {...{ orderId, lineId, onOutcome }} /> : null}
          {picked === 'adjust' ? <AdjustForm key="adjust" {...{ orderId, lineId, onOutcome }} /> : null}
          {picked === 'agreePartial' ? <PartialForm key="partial" {...{ orderId, lineId, onOutcome }} /> : null}
          {picked === 'cancelLine' ? (
            <CancelForm
              key="cancel"
              {...{ orderId, lineId, onOutcome }}
              lastLine={lastLine && !cancelledOrder}
              askDisposition={lastLine && depositReceived && !cancelledOrder}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StockFacts({ stock }: { stock: StockView }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  return (
    <dl aria-label={t.resolve.stock} className="flex flex-wrap gap-x-6 gap-y-1">
      <dt className="sr-only">{t.resolve.stock}</dt>
      {(
        [
          [t.resolve.physical, stock.physical],
          [t.resolve.reserved, stock.reserved],
          [t.resolve.available, stock.available],
        ] as const
      ).map(([name, value]) => (
        <div key={name} className="flex gap-2">
          <dt className="text-muted-foreground">{name}</dt>
          <dd>{formatNumber(value, locale)}</dd>
        </div>
      ))}
    </dl>
  );
}

interface FormProps {
  orderId: string;
  lineId: string;
  onOutcome?: (outcome: PreparationOutcome) => void;
}

/** The stock a refused adjustment answers with (409 `adjustment_below_reserved`). */
function refusedStock(error: unknown): StockView | null {
  if (!(error instanceof ApiError)) return null;
  return (error.body as { stock?: StockView | null } | undefined)?.stock ?? null;
}

/**
 * Sends one decision. Field errors from the server land on the form; any
 * other refusal is returned for the alert under it.
 */
async function send<T extends FieldValues>(
  form: UseFormReturn<T, unknown, unknown>,
  fields: readonly string[],
  action: () => Promise<PreparationActionResult>,
  onOutcome?: (outcome: PreparationOutcome) => void,
) {
  try {
    const result = await action();
    onOutcome?.(result.outcome);
  } catch (error) {
    for (const [path, code] of Object.entries(errorFields(error))) {
      if (fields.includes(path)) form.setError(path as FieldPath<T>, { message: code });
    }
  }
}

function Refusal({ error }: { error: unknown }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  if (!error || Object.keys(errorFields(error)).length > 0) return null;
  const stock = refusedStock(error);
  return (
    <div role="alert" className="grid gap-1 text-destructive">
      <p>{fulfillmentCodeMessage(locale, errorCode(error))}</p>
      {stock ? (
        <p>
          {t.resolve.physical} {formatNumber(stock.physical, locale)} · {t.resolve.reserved}{' '}
          {formatNumber(stock.reserved, locale)}
        </p>
      ) : null}
    </div>
  );
}

function Submit({ busy, children }: { busy: boolean; children?: ReactNode }) {
  const t = fulfillmentMessages(useUiStore((state) => state.locale));
  return (
    <div>
      <Button type="submit" size="sm" disabled={busy}>
        {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
        {busy ? t.resolve.saving : (children ?? t.resolve.save)}
      </Button>
    </div>
  );
}

function ReturnForm({ orderId, lineId, onOutcome }: FormProps) {
  const back = useReturnLine(orderId);
  const t = fulfillmentMessages(useUiStore((state) => state.locale));
  async function submit(event: FormEvent) {
    event.preventDefault();
    back.reset();
    try {
      const result = await back.mutateAsync({ lineId });
      onOutcome?.(result.outcome);
    } catch {
      // Shown by <Refusal>.
    }
  }
  return (
    <form noValidate aria-label={t.resolve.choices.return} className="grid gap-3" onSubmit={(event) => void submit(event)}>
      <Refusal error={back.error} />
      <Submit busy={back.isPending} />
    </form>
  );
}

function AdjustForm({ orderId, lineId, onOutcome }: FormProps) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const adjust = useAdjustLine(orderId);
  const form = useForm<AdjustHeldLineInput, unknown, AdjustHeldLineBody>({
    resolver: zodResolver(adjustHeldLineSchema),
    defaultValues: { reason: '' },
  });
  const errors = form.formState.errors;
  const quantityError = errors.quantity?.message;
  return (
    <form
      noValidate
      aria-label={t.resolve.choices.adjust}
      className="grid gap-3"
      onSubmit={(event) =>
        void form.handleSubmit(async (values) => {
          adjust.reset();
          await send(form, ['quantity', 'reason'], () => adjust.mutateAsync({ lineId, ...values }), onOutcome);
        })(event)
      }
    >
      <FormField
        id={`adjust-quantity-${lineId}`}
        label={t.resolve.quantity}
        type="number"
        inputMode="numeric"
        dir="ltr"
        className="w-28"
        error={quantityError ? t.resolve.quantityInvalid : undefined}
        {...form.register('quantity', { valueAsNumber: true })}
      />
      <FormField
        id={`adjust-reason-${lineId}`}
        label={t.resolve.reason}
        error={errors.reason?.message ? fulfillmentCodeMessage(locale, errors.reason.message) : undefined}
        {...form.register('reason')}
      />
      <Refusal error={adjust.error} />
      <Submit busy={form.formState.isSubmitting} />
    </form>
  );
}

function PartialForm({ orderId, lineId, onOutcome }: FormProps) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const agree = useAgreePartial(orderId);
  const form = useForm<PartialShipmentInput, unknown, PartialShipmentBody>({
    resolver: zodResolver(partialShipmentSchema),
    defaultValues: { note: '' },
  });
  const code = form.formState.errors.note?.message;
  return (
    <form
      noValidate
      aria-label={t.resolve.choices.agreePartial}
      className="grid gap-3"
      onSubmit={(event) =>
        void form.handleSubmit(async (values) => {
          agree.reset();
          await send(form, ['note'], () => agree.mutateAsync({ lineId, ...values }), onOutcome);
        })(event)
      }
    >
      <FormField
        id={`partial-note-${lineId}`}
        label={t.resolve.note}
        error={code ? fulfillmentCodeMessage(locale, code) : undefined}
        {...form.register('note')}
      />
      <Refusal error={agree.error} />
      <Submit busy={form.formState.isSubmitting} />
    </form>
  );
}

function CancelForm({
  orderId,
  lineId,
  onOutcome,
  lastLine,
  askDisposition,
}: FormProps & { lastLine: boolean; askDisposition: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const cancel = useCancelLine(orderId);
  const id = useId();
  const form = useForm<CancelHeldLineInput, unknown, CancelHeldLineBody>({
    resolver: zodResolver(cancelHeldLineSchema),
    defaultValues: { reason: '', disposition: null, dispositionNote: '' },
  });
  const errors = form.formState.errors;
  const message = (code: string | undefined) => (code ? fulfillmentCodeMessage(locale, code) : undefined);
  return (
    <form
      noValidate
      aria-label={t.resolve.choices.cancelLine}
      className="grid gap-3"
      onSubmit={(event) =>
        void form.handleSubmit(async (values) => {
          if (askDisposition && !values.disposition) {
            form.setError('disposition', { message: 'disposition_required' });
            return;
          }
          cancel.reset();
          const body = askDisposition ? values : { ...values, disposition: null, dispositionNote: null };
          await send(
            form,
            ['reason', 'disposition', 'dispositionNote'],
            () => cancel.mutateAsync({ lineId, ...body }),
            onOutcome,
          );
        })(event)
      }
    >
      {lastLine ? <p className="font-medium text-destructive">{t.resolve.lastLine}</p> : null}
      <FormField
        id={`cancel-reason-${lineId}`}
        label={t.resolve.cancelReason}
        error={message(errors.reason?.message)}
        {...form.register('reason')}
      />
      {askDisposition ? (
        <>
          <fieldset
            className="grid gap-2"
            aria-describedby={errors.disposition ? `${id}-disposition-error` : undefined}
          >
            <legend className="mb-1 font-medium">{t.resolve.disposition}</legend>
            {DEPOSIT_DISPOSITIONS.map((value) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" value={value} className="size-4 accent-primary" {...form.register('disposition')} />
                {t.dispositions[value]}
              </label>
            ))}
            {errors.disposition?.message ? (
              <p id={`${id}-disposition-error`} className="text-destructive">
                {message(errors.disposition.message)}
              </p>
            ) : null}
          </fieldset>
          <FormField
            id={`cancel-note-${lineId}`}
            label={t.resolve.dispositionNote}
            error={message(errors.dispositionNote?.message)}
            {...form.register('dispositionNote')}
          />
        </>
      ) : null}
      <Refusal error={cancel.error} />
      <Submit busy={form.formState.isSubmitting} />
    </form>
  );
}
