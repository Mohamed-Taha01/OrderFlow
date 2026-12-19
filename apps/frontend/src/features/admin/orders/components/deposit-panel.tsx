import { zodResolver } from '@hookform/resolvers/zod';
import {
  setDepositSchema,
  type OrderAction,
  type OrderActionResult,
  type OrderDetail,
  type SetDepositBody,
  type SetDepositInput,
} from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatMoney } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useReceiveDeposit, useSetDeposit, useWithdrawDeposit } from '../api';
import { orderMessages } from '../messages';
import { fieldErrorsOf } from '../action-errors';
import { ActionError } from './action-error';
import { DepositFields } from './action-fields';

const FIELDS = /^(amount|channel|reference)$/;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/** Request or correct the deposit: amount, channel, and an optional reference. */
function DepositForm({
  order,
  label,
  onDone,
}: {
  order: OrderDetail;
  label: string;
  onDone: (result: OrderActionResult) => void;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const save = useSetDeposit(order.id);
  const form = useForm<SetDepositInput, unknown, SetDepositBody>({
    resolver: zodResolver(setDepositSchema),
    defaultValues: {
      expectedUpdatedAt: order.updatedAt,
      amount: order.deposit.amount ?? '',
      channel: order.deposit.channel ?? '',
      reference: order.deposit.reference ?? '',
    },
  });
  const errors = form.formState.errors;

  async function submit(values: SetDepositBody) {
    save.reset();
    try {
      onDone(
        await save.mutateAsync({
          ...values,
          expectedUpdatedAt: order.updatedAt,
        }),
      );
    } catch (error) {
      for (const [path, code] of fieldErrorsOf(error, FIELDS))
        form.setError(path as FieldPath<SetDepositInput>, { message: code });
    }
  }

  const busy = form.formState.isSubmitting;
  return (
    <form
      noValidate
      aria-label={label}
      className="grid gap-3 rounded-lg border p-3"
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <DepositFields
        field={(name) => form.register(name)}
        error={(name) => errors[name]?.message}
      />
      {save.isError && fieldErrorsOf(save.error, FIELDS).length === 0 ? (
        <ActionError
          error={save.error}
          onRetry={() => void form.handleSubmit(submit)()}
        />
      ) : null}
      <div>
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
          {busy ? t.common.saving : t.actions.depositSave}
        </Button>
      </div>
    </form>
  );
}

/**
 * US3: the deposit as the store holds it (FR-012–FR-020): amount, channel,
 * reference, who received it and when, and the balance due. Request,
 * correct, withdraw, and receive are offered by `orderActions`.
 */
export function DepositPanel({
  order,
  actions,
  onDone,
}: {
  order: OrderDetail;
  actions: ReadonlySet<OrderAction>;
  onDone: (result: OrderActionResult) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const [editing, setEditing] = useState(false);
  const withdraw = useWithdrawDeposit(order.id);
  const receive = useReceiveDeposit(order.id);
  const deposit = order.deposit;
  const money = (amount: string) => formatMoney(amount, locale);
  const canEdit =
    actions.has('requestDeposit') || actions.has('correctDeposit');
  const formLabel = actions.has('correctDeposit')
    ? t.actions.depositCorrect
    : t.actions.depositRequest;

  const run = (mutation: typeof withdraw) => () => {
    withdraw.reset();
    receive.reset();
    mutation.mutate(
      { expectedUpdatedAt: order.updatedAt },
      { onSuccess: onDone },
    );
  };
  const failed = withdraw.isError ? withdraw : receive.isError ? receive : null;

  return (
    <div className="grid gap-4">
      <dl className="grid gap-2">
        <Row label={t.detail.deposit}>{t.deposit[deposit.status]}</Row>
        {deposit.amount ? (
          <Row label={t.actions.amount}>
            <span dir="ltr">{money(deposit.amount)}</span>
          </Row>
        ) : null}
        {deposit.channel ? (
          <Row label={t.actions.channel}>{deposit.channel}</Row>
        ) : null}
        {deposit.reference ? (
          <Row label={t.actions.reference}>
            <span dir="ltr">{deposit.reference}</span>
          </Row>
        ) : null}
        {deposit.receivedBy ? (
          <Row label={t.actions.receivedBy}>
            <span dir="ltr">{deposit.receivedBy.email}</span>
          </Row>
        ) : null}
        {deposit.receivedAt ? (
          <Row label={t.actions.receivedAt}>
            {formatDateTime(deposit.receivedAt, locale)}
          </Row>
        ) : null}
        {deposit.disposition ? (
          <Row label={t.actions.disposition}>
            {t.dispositions[deposit.disposition]}
          </Row>
        ) : null}
        <Row label={t.detail.balanceDue}>
          <span dir="ltr">{money(order.balanceDue)}</span>
        </Row>
      </dl>

      {canEdit && editing ? (
        <DepositForm
          order={order}
          label={formLabel}
          onDone={(result) => {
            setEditing(false);
            onDone(result);
          }}
        />
      ) : null}

      {failed ? (
        <ActionError
          error={failed.error}
          onRetry={run(failed === withdraw ? withdraw : receive)}
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        {actions.has('receiveDeposit') ? (
          <Button
            type="button"
            size="sm"
            disabled={receive.isPending}
            onClick={run(receive)}
          >
            {receive.isPending ? (
              <Loader2Icon className="animate-spin" aria-hidden />
            ) : null}
            {receive.isPending ? t.actions.working : t.actions.depositReceive}
          </Button>
        ) : null}
        {canEdit && !editing ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setEditing(true)}
          >
            {formLabel}
          </Button>
        ) : null}
        {actions.has('withdrawDeposit') ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={withdraw.isPending}
            onClick={run(withdraw)}
          >
            {withdraw.isPending ? (
              <Loader2Icon className="animate-spin" aria-hidden />
            ) : null}
            {withdraw.isPending ? t.actions.working : t.actions.depositWithdraw}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
