import { zodResolver } from '@hookform/resolvers/zod';
import {
  CONTACT_RESULTS,
  contactAttemptSchema,
  type ContactAttemptBody,
  type ContactAttemptInput,
  type OrderActionResult,
  type OrderDetail,
} from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { useId } from 'react';
import { type FieldPath, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useUiStore } from '@/stores/ui-store';
import { useRecordAttempt } from '../api';
import { orderMessages } from '../messages';
import { fieldErrorsOf } from '../action-errors';
import { ActionError } from './action-error';
import {
  DepositFields,
  DispositionFields,
  FieldError,
  NoteField,
} from './action-fields';

const EMPTY_DEPOSIT = { amount: '', channel: '', reference: '' };

const FIELDS =
  /^(result|notes|deposit\.(amount|channel|reference)|disposition|dispositionNote)$/;

/**
 * US1, US4: one call with the customer (FR-001–FR-006). `Confirmed` may ask
 * for a deposit (with `orders.deposit`); `Refused` on a received deposit
 * asks what happened to it (E-18). The page shows the outcome; the panel
 * stays for another call after `recorded`.
 */
export function ContactAttemptPanel({
  order,
  canDeposit,
  onDone,
}: {
  order: OrderDetail;
  canDeposit: boolean;
  onDone: (result: OrderActionResult) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const id = useId();
  const record = useRecordAttempt(order.id);
  const defaults: ContactAttemptInput = {
    expectedUpdatedAt: order.updatedAt,
    result: undefined as unknown as ContactAttemptInput['result'],
    notes: '',
    deposit: null,
    disposition: null,
    dispositionNote: '',
  };
  const form = useForm<ContactAttemptInput, unknown, ContactAttemptBody>({
    resolver: zodResolver(contactAttemptSchema),
    defaultValues: defaults,
  });
  const errors = form.formState.errors;
  const result = useWatch({ control: form.control, name: 'result' });
  const deposit = useWatch({ control: form.control, name: 'deposit' });
  const offerDeposit =
    result === 'Confirmed' &&
    canDeposit &&
    order.deposit.status === 'NotRequested';
  const askDisposition =
    result === 'Refused' && order.deposit.status === 'Received';
  // A refusal on a received deposit must say what happened to the money,
  // which takes `orders.deposit` (E-18): without it, the API would refuse.
  const refusalNeedsDeposit =
    order.deposit.status === 'Received' && !canDeposit;
  const results = CONTACT_RESULTS.filter(
    (value) => value !== 'Refused' || !refusalNeedsDeposit,
  );

  async function submit(values: ContactAttemptBody) {
    if (askDisposition && !values.disposition) {
      form.setError('disposition', { message: 'disposition_required' });
      return;
    }
    record.reset();
    try {
      const answer = await record.mutateAsync({
        ...values,
        expectedUpdatedAt: order.updatedAt,
        deposit: offerDeposit ? values.deposit : null,
        disposition: askDisposition ? values.disposition : null,
        dispositionNote: askDisposition ? values.dispositionNote : null,
      });
      form.reset({ ...defaults, expectedUpdatedAt: answer.order.updatedAt });
      onDone(answer);
    } catch (error) {
      for (const [path, code] of fieldErrorsOf(error, FIELDS))
        form.setError(path as FieldPath<ContactAttemptInput>, {
          message: code,
        });
    }
  }

  const fieldErrors = fieldErrorsOf(record.error, FIELDS);
  const busy = form.formState.isSubmitting;

  return (
    <form
      noValidate
      aria-label={t.actions.confirmation}
      className="grid gap-4"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <fieldset
        className="grid gap-2"
        aria-describedby={errors.result ? `${id}-result` : undefined}
      >
        <legend className="mb-1 text-sm font-medium">{t.actions.result}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {results.map((value) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                value={value}
                className="size-4 accent-primary"
                {...form.register('result', {
                  onChange: () => {
                    form.setValue('deposit', null);
                    form.setValue('disposition', null);
                  },
                })}
              />
              {t.results[value]}
            </label>
          ))}
        </div>
        {refusalNeedsDeposit ? (
          <p className="text-xs text-muted-foreground">
            {t.actions.refusalNeedsDeposit}
          </p>
        ) : null}
        <FieldError id={`${id}-result`} code={errors.result?.message} />
      </fieldset>

      {offerDeposit ? (
        <div className="grid gap-3 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-deposit`}
              checked={deposit !== null && deposit !== undefined}
              onCheckedChange={(checked) =>
                form.setValue(
                  'deposit',
                  checked === true ? EMPTY_DEPOSIT : null,
                )
              }
            />
            <Label htmlFor={`${id}-deposit`}>{t.actions.requestDeposit}</Label>
          </div>
          {deposit ? (
            <DepositFields
              field={(name) => form.register(`deposit.${name}`)}
              error={(name) => errors.deposit?.[name]?.message}
            />
          ) : null}
        </div>
      ) : null}

      {askDisposition ? (
        <DispositionFields
          field={(name) => form.register(name)}
          error={(name) => errors[name]?.message}
        />
      ) : null}

      <NoteField
        label={t.actions.note}
        registration={form.register('notes')}
        code={errors.notes?.message}
      />

      {record.isError && fieldErrors.length === 0 ? (
        <ActionError
          error={record.error}
          onRetry={() => void form.handleSubmit(submit)()}
        />
      ) : null}

      <div>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {busy ? t.actions.recording : t.actions.record}
        </Button>
      </div>
    </form>
  );
}
