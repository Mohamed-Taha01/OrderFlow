import { zodResolver } from '@hookform/resolvers/zod';
import {
  agreementNeeded,
  type HandOverBody,
  type HandOverInput,
  handOverSchema,
  type ShipmentActionResult,
  type ShippingView,
} from '@orderflow/shared';
import { CircleAlertIcon, Loader2Icon, TruckIcon } from 'lucide-react';
import { useId } from 'react';
import { type FieldPath, useForm, useWatch } from 'react-hook-form';
import { textareaClass } from '@/components/field-styles';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { errorCode, errorFields } from '@/lib/error-messages';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useCouriers, useHandOver } from '../api';
import { shippingCodeMessage, shippingFieldMessage, shippingMessages } from '../messages';

const FIELDS = ['courier', 'trackingNumber', 'lines', 'customerAgreementNote'] as const;

/**
 * Hand packed lines to the courier (plan.md §7.7, §7.8): whole lines only
 * (E-21), every ready line ticked by default. The agreement note shows only
 * when a line stays behind, pre-filled from a week-9 partial-shipment case;
 * the server decides either way (research.md R5).
 */
export function HandOverForm({
  view,
  onDone,
}: {
  view: ShippingView;
  onDone: (result: ShipmentActionResult) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = shippingMessages(locale);
  const id = useId();
  const ready = view.lines.filter((line) => line.shippable);
  const couriers = useCouriers(true);
  const handOver = useHandOver(view.orderId);
  const prefilled = view.lines.find((line) => line.partialAgreementNote)?.partialAgreementNote ?? '';

  const form = useForm<HandOverInput, unknown, HandOverBody>({
    resolver: zodResolver(handOverSchema),
    defaultValues: {
      courier: '',
      trackingNumber: '',
      lines: ready.map((line) => ({ orderItemId: line.orderItemId, quantity: line.quantity })),
      customerAgreementNote: prefilled,
      expectedUpdatedAt: view.updatedAt,
    },
  });
  const errors = form.formState.errors;
  const chosen = useWatch({ control: form.control, name: 'lines' });
  const chosenIds = new Set(chosen.map((line) => line.orderItemId));
  const needsAgreement = agreementNeeded(view.lines, chosenIds);

  const toggle = (orderItemId: string, quantity: number, on: boolean) => {
    const rest = chosen.filter((line) => line.orderItemId !== orderItemId);
    form.setValue('lines', on ? [...rest, { orderItemId, quantity }] : rest, { shouldValidate: form.formState.isSubmitted });
  };

  async function submit(values: HandOverBody) {
    handOver.reset();
    if (needsAgreement && !values.customerAgreementNote) {
      form.setError('customerAgreementNote', { message: 'required' });
      return;
    }
    try {
      const answer = await handOver.mutateAsync({
        ...values,
        customerAgreementNote: needsAgreement ? values.customerAgreementNote : null,
        expectedUpdatedAt: view.updatedAt,
      });
      form.reset({
        courier: '',
        trackingNumber: '',
        lines: answer.shipping.lines
          .filter((line) => line.shippable)
          .map((line) => ({ orderItemId: line.orderItemId, quantity: line.quantity })),
        customerAgreementNote: '',
        expectedUpdatedAt: answer.shipping.updatedAt,
      });
      onDone(answer);
    } catch (error) {
      for (const [path, code] of Object.entries(errorFields(error))) {
        if ((FIELDS as readonly string[]).includes(path)) {
          form.setError(path as FieldPath<HandOverInput>, { message: code });
        }
      }
    }
  }

  const fieldError = (name: (typeof FIELDS)[number]) => {
    const code = (errors[name] as { message?: string } | undefined)?.message;
    return code ? shippingFieldMessage(locale, name, code) : undefined;
  };
  const failed = handOver.isError && Object.keys(errorFields(handOver.error)).length === 0;
  const busy = form.formState.isSubmitting;

  if (ready.length === 0) {
    return <p className="text-sm text-muted-foreground">{t.nothingReady}</p>;
  }

  return (
    <form
      noValidate
      aria-label={t.handOver}
      className="grid gap-4"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <fieldset className="grid gap-2" aria-invalid={errors.lines ? true : undefined}>
        <legend className="mb-1 text-sm font-medium">{t.ready}</legend>
        {ready.map((line) => {
          const variant = [line.size, line.color].filter(Boolean).join(' / ');
          const boxId = `${id}-${line.orderItemId}`;
          return (
            <div key={line.orderItemId} className="flex items-center gap-3">
              <Checkbox
                id={boxId}
                checked={chosenIds.has(line.orderItemId)}
                onCheckedChange={(value) => toggle(line.orderItemId, line.quantity, value === true)}
              />
              <Label htmlFor={boxId} className="flex flex-wrap gap-x-2 font-normal">
                <span className="font-medium">{line.productName}</span>
                {variant ? <span className="text-muted-foreground">{variant}</span> : null}
                <span dir="ltr" className="text-muted-foreground">
                  {line.sku}
                </span>
                <span>× {formatNumber(line.quantity, locale)}</span>
              </Label>
            </div>
          );
        })}
        {fieldError('lines') ? <p className="text-sm text-destructive">{fieldError('lines')}</p> : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          id={`${id}-courier`}
          label={t.courier}
          hint={t.courierHint}
          list={`${id}-couriers`}
          autoComplete="off"
          error={fieldError('courier')}
          {...form.register('courier')}
        />
        <datalist id={`${id}-couriers`}>
          {(couriers.data?.items ?? []).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <FormField
          id={`${id}-tracking`}
          label={t.trackingNumber}
          dir="ltr"
          autoComplete="off"
          error={fieldError('trackingNumber')}
          {...form.register('trackingNumber')}
        />
      </div>

      {needsAgreement ? (
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-agreement`}>{t.agreement}</Label>
          <p id={`${id}-agreement-hint`} className="text-xs text-muted-foreground">
            {t.agreementHint}
          </p>
          <textarea
            id={`${id}-agreement`}
            className={textareaClass}
            aria-invalid={errors.customerAgreementNote ? true : undefined}
            aria-describedby={`${id}-agreement-hint${errors.customerAgreementNote ? ` ${id}-agreement-error` : ''}`}
            {...form.register('customerAgreementNote')}
          />
          {fieldError('customerAgreementNote') ? (
            <p id={`${id}-agreement-error`} className="text-sm text-destructive">
              {fieldError('customerAgreementNote')}
            </p>
          ) : null}
        </div>
      ) : null}

      {failed ? (
        <Alert variant="destructive" role="alert">
          <CircleAlertIcon aria-hidden />
          <AlertDescription>
            {errorCode(handOver.error) === 'order_stale'
              ? t.stale
              : shippingCodeMessage(locale, errorCode(handOver.error))}
          </AlertDescription>
        </Alert>
      ) : null}

      <div>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <TruckIcon aria-hidden />}
          {busy ? t.handingOver : t.handOver}
        </Button>
      </div>
    </form>
  );
}
