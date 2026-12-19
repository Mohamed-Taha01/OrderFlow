import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CancelLineBody,
  type CancelLineInput,
  cancelLineSchema,
  type OrderActionResult,
  type OrderDetail,
  type OrderLineView,
} from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { type FieldPath, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { useUiStore } from '@/stores/ui-store';
import { useCancelLine } from '../api';
import { fieldErrorsOf } from '../action-errors';
import { orderMessages } from '../messages';
import { ActionError } from './action-error';
import { DispositionFields, NoteField } from './action-fields';

const FIELDS = /^(reason|disposition|dispositionNote)$/;

/**
 * Cancel one unshipped line (specs/010-shipping-tracking E-21): a reason is
 * required; its reservation is released and physical stock never changes.
 * The last line of an order with nothing shipped cancels the order, so a
 * received deposit then needs its disposition, as the order's cancel does.
 */
export function CancelLinePanel({
  order,
  line,
  canDeposit,
  onDone,
  onClose,
}: {
  order: OrderDetail;
  line: OrderLineView;
  canDeposit: boolean;
  onDone: (result: OrderActionResult) => void;
  onClose: () => void;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const cancel = useCancelLine(order.id);
  const othersActive = order.lines.some(
    (other) => other.id !== line.id && (other.lineStatus === 'Open' || other.lineStatus === 'Held'),
  );
  const anyShipped = order.lines.some((other) => other.lineStatus === 'Shipped');
  const askDisposition = !othersActive && !anyShipped && order.deposit.status === 'Received' && canDeposit;
  const form = useForm<CancelLineInput, unknown, CancelLineBody>({
    resolver: zodResolver(cancelLineSchema),
    defaultValues: { reason: '', disposition: null, dispositionNote: '' },
  });
  const errors = form.formState.errors;
  const variant = [line.size, line.color].filter(Boolean).join(' / ');
  const name = variant ? `${line.productName} (${variant})` : line.productName;

  async function submit(values: CancelLineBody) {
    if (askDisposition && !values.disposition) {
      form.setError('disposition', { message: 'disposition_required' });
      return;
    }
    cancel.reset();
    try {
      const answer = await cancel.mutateAsync({
        lineId: line.id,
        ...values,
        disposition: askDisposition ? values.disposition : null,
        dispositionNote: askDisposition ? values.dispositionNote : null,
      });
      onDone(answer);
    } catch (error) {
      for (const [path, code] of fieldErrorsOf(error, FIELDS))
        form.setError(path as FieldPath<CancelLineInput>, { message: code });
    }
  }

  const busy = form.formState.isSubmitting;
  return (
    <form
      noValidate
      aria-label={t.actions.cancelLineTitle(name)}
      className="grid gap-4 rounded-lg border p-4"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <h3 className="font-medium">{t.actions.cancelLineTitle(name)}</h3>
      <p className="text-sm text-muted-foreground">{t.actions.cancelLineNote}</p>
      <NoteField
        label={t.actions.cancelReason}
        registration={form.register('reason')}
        code={errors.reason?.message}
      />
      {askDisposition ? (
        <DispositionFields field={(field) => form.register(field)} error={(field) => errors[field]?.message} />
      ) : null}
      {cancel.isError && fieldErrorsOf(cancel.error, FIELDS).length === 0 ? (
        <ActionError error={cancel.error} onRetry={() => void form.handleSubmit(submit)()} />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {busy ? t.actions.working : t.actions.cancelLineConfirm}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          {t.actions.close}
        </Button>
      </div>
    </form>
  );
}
