import { DEPOSIT_DISPOSITIONS } from '@orderflow/shared';
import { useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { textareaClass } from '@/components/field-styles';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUiStore } from '@/stores/ui-store';
import { orderCodeMessage, orderMessages } from '../messages';

/**
 * Fields more than one confirmation form asks for: the deposit (contact
 * attempt, deposit panel) and the disposition of a received deposit (refused
 * call, cancellation). Each form gives its own registration, so the paths
 * stay its own (`deposit.amount` or `amount`).
 */

type Registered<K extends string> = (name: K) => UseFormRegisterReturn;
type ErrorOf<K extends string> = (name: K) => string | undefined;

export function FieldError({ id, code }: { id: string; code?: string }) {
  const locale = useUiStore((state) => state.locale);
  if (!code) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {orderCodeMessage(locale, code)}
    </p>
  );
}

export function DepositFields({
  field,
  error,
}: {
  field: Registered<'amount' | 'channel' | 'reference'>;
  error: ErrorOf<'amount' | 'channel' | 'reference'>;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const id = useId();
  const one = (
    name: 'amount' | 'channel' | 'reference',
    label: string,
    extra: Record<string, string> = {},
  ) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Input
        id={`${id}-${name}`}
        aria-invalid={error(name) ? true : undefined}
        aria-describedby={error(name) ? `${id}-${name}-error` : undefined}
        {...extra}
        {...field(name)}
      />
      <FieldError id={`${id}-${name}-error`} code={error(name)} />
    </div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {one('amount', t.actions.amount, { inputMode: 'decimal', dir: 'ltr' })}
      {one('channel', t.actions.channel, {
        placeholder: t.actions.channelHint,
      })}
      {one('reference', t.actions.reference, { dir: 'ltr' })}
    </div>
  );
}

export function DispositionFields({
  field,
  error,
}: {
  field: Registered<'disposition' | 'dispositionNote'>;
  error: ErrorOf<'disposition' | 'dispositionNote'>;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const id = useId();
  return (
    <div className="grid gap-3">
      <fieldset
        className="grid gap-2"
        aria-describedby={error('disposition') ? `${id}-error` : undefined}
      >
        <legend className="mb-1 text-sm font-medium">
          {t.actions.disposition}
        </legend>
        {DEPOSIT_DISPOSITIONS.map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              value={value}
              className="size-4 accent-primary"
              {...field('disposition')}
            />
            {t.dispositions[value]}
          </label>
        ))}
        <FieldError id={`${id}-error`} code={error('disposition')} />
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-note`}>{t.actions.dispositionNote}</Label>
        <Input id={`${id}-note`} {...field('dispositionNote')} />
        <FieldError id={`${id}-note-error`} code={error('dispositionNote')} />
      </div>
    </div>
  );
}

/** A note textarea with its label. */
export function NoteField({
  label,
  registration,
  code,
}: {
  label: string;
  registration: UseFormRegisterReturn;
  code?: string;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <textarea
        id={id}
        className={textareaClass}
        aria-invalid={code ? true : undefined}
        {...registration}
      />
      <FieldError id={`${id}-error`} code={code} />
    </div>
  );
}
