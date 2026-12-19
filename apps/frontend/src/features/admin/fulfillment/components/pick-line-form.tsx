import { zodResolver } from '@hookform/resolvers/zod';
import {
  type OrderLineView,
  type PreparationOutcome,
  type RecordPickBody,
  type RecordPickInput,
  recordPickSchema,
} from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { type FieldPath, useForm, useWatch } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import { useRecordPick } from '../api';
import { fulfillmentCodeMessage, fulfillmentMessages } from '../messages';

/**
 * US2 and US3: one pick on one line (FR-009–FR-016). The quantity defaults
 * to the line quantity; below it the line is short, a reason is required,
 * and the store holds the line and opens a discrepancy case (E-19).
 */
export function PickLineForm({
  orderId,
  line,
  onOutcome,
}: {
  orderId: string;
  line: OrderLineView;
  onOutcome?: (outcome: PreparationOutcome) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const pick = useRecordPick(orderId);
  const form = useForm<RecordPickInput, unknown, RecordPickBody>({
    resolver: zodResolver(recordPickSchema),
    defaultValues: { pickedQuantity: line.quantity, reason: '' },
  });
  const errors = form.formState.errors;
  const quantity = useWatch({ control: form.control, name: 'pickedQuantity' });
  const short = typeof quantity === 'number' && quantity < line.quantity;
  const message = (code: string | undefined) => (code ? fulfillmentCodeMessage(locale, code) : undefined);

  async function submit(values: RecordPickBody) {
    if (values.pickedQuantity > line.quantity) {
      form.setError('pickedQuantity', { message: 'above_quantity' });
      return;
    }
    if (values.pickedQuantity < line.quantity && !values.reason) {
      form.setError('reason', { message: 'required' });
      return;
    }
    pick.reset();
    try {
      const result = await pick.mutateAsync({ lineId: line.id, ...values });
      onOutcome?.(result.outcome);
    } catch (error) {
      for (const [path, code] of Object.entries(errorFields(error))) {
        if (path === 'pickedQuantity' || path === 'reason') {
          form.setError(path as FieldPath<RecordPickInput>, { message: code });
        }
      }
    }
  }

  const busy = form.formState.isSubmitting;
  const serverError = pick.isError && Object.keys(errorFields(pick.error)).length === 0;
  return (
    <form
      noValidate
      aria-label={`${t.pick.save} ${line.sku}`}
      className="grid gap-3"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <FormField
        id={`pick-${line.id}`}
        label={t.pick.quantity}
        type="number"
        inputMode="numeric"
        min={0}
        max={line.quantity}
        dir="ltr"
        className="w-28"
        error={message(errors.pickedQuantity?.message)}
        {...form.register('pickedQuantity', { valueAsNumber: true })}
      />
      {short ? (
        <FormField
          id={`pick-reason-${line.id}`}
          label={t.pick.reason}
          hint={t.pick.reasonHint}
          error={message(errors.reason?.message)}
          {...form.register('reason')}
        />
      ) : null}
      {serverError ? (
        <p role="alert" className="text-sm text-destructive">
          {fulfillmentCodeMessage(locale, errorCode(pick.error))}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="sm" variant={short ? 'destructive' : 'default'} disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {busy ? t.pick.saving : t.pick.save}
        </Button>
      </div>
    </form>
  );
}
