import { zodResolver } from '@hookform/resolvers/zod';
import {
  cancelOrderSchema,
  type CancelOrderBody,
  type CancelOrderInput,
  type OrderActionResult,
  type OrderDetail,
} from '@orderflow/shared';
import { Loader2Icon, XCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { useUiStore } from '@/stores/ui-store';
import { useCancelOrder } from '../api';
import { orderMessages } from '../messages';
import { fieldErrorsOf } from '../action-errors';
import { ActionError } from './action-error';
import { DispositionFields, NoteField } from './action-fields';

const FIELDS = /^(reason|disposition|dispositionNote)$/;

/**
 * US5: cancel before courier handover (FR-024–FR-030). A reason is
 * required; a received deposit also needs what happened to it. Any stock
 * reserved for the order is released; physical stock never changes.
 */
export function CancelPanel({
  order,
  onDone,
}: {
  order: OrderDetail;
  onDone: (result: OrderActionResult) => void;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const [open, setOpen] = useState(false);
  const cancel = useCancelOrder(order.id);
  const askDisposition = order.deposit.status === 'Received';
  const form = useForm<CancelOrderInput, unknown, CancelOrderBody>({
    resolver: zodResolver(cancelOrderSchema),
    defaultValues: {
      expectedUpdatedAt: order.updatedAt,
      reason: '',
      disposition: null,
      dispositionNote: '',
    },
  });
  const errors = form.formState.errors;

  async function submit(values: CancelOrderBody) {
    if (askDisposition && !values.disposition) {
      form.setError('disposition', { message: 'disposition_required' });
      return;
    }
    cancel.reset();
    try {
      const answer = await cancel.mutateAsync({
        ...values,
        expectedUpdatedAt: order.updatedAt,
        disposition: askDisposition ? values.disposition : null,
        dispositionNote: askDisposition ? values.dispositionNote : null,
      });
      setOpen(false);
      onDone(answer);
    } catch (error) {
      for (const [path, code] of fieldErrorsOf(error, FIELDS))
        form.setError(path as FieldPath<CancelOrderInput>, { message: code });
    }
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="text-destructive"
        onClick={() => setOpen(true)}
      >
        <XCircleIcon aria-hidden />
        {t.actions.cancelOrder}
      </Button>
    );
  }

  const busy = form.formState.isSubmitting;
  return (
    <form
      noValidate
      aria-label={t.actions.cancelTitle}
      className="grid gap-4"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <p className="text-sm text-muted-foreground">{t.actions.cancelNote}</p>
      <NoteField
        label={t.actions.cancelReason}
        registration={form.register('reason')}
        code={errors.reason?.message}
      />
      {askDisposition ? (
        <DispositionFields
          field={(name) => form.register(name)}
          error={(name) => errors[name]?.message}
        />
      ) : null}
      {cancel.isError && fieldErrorsOf(cancel.error, FIELDS).length === 0 ? (
        <ActionError
          error={cancel.error}
          onRetry={() => void form.handleSubmit(submit)()}
        />
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {busy ? t.actions.working : t.actions.cancelConfirm}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          {t.actions.close}
        </Button>
      </div>
    </form>
  );
}
