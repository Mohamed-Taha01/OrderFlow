import type { PreparationAction, PreparationOutcome, PreparationView } from '@orderflow/shared';
import { Loader2Icon, PlayIcon, UserRoundCogIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errorCode } from '@/lib/error-messages';
import { formatDateTime } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useStartPreparation, useTakeOver } from '../api';
import { fulfillmentCodeMessage, fulfillmentMessages } from '../messages';

/**
 * US1 and US4: who prepares the order and since when, with start and
 * takeover as the shared rule offers them (research.md R11).
 */
export function PreparationHeader({
  view,
  actions,
  onOutcome,
}: {
  view: PreparationView;
  actions: ReadonlySet<PreparationAction>;
  onOutcome?: (outcome: PreparationOutcome) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const id = view.order.id;
  const start = useStartPreparation(id);
  const takeOver = useTakeOver(id);
  const [confirming, setConfirming] = useState(false);
  const preparation = view.order.preparation;
  const failed = start.isError ? start.error : takeOver.isError ? takeOver.error : null;

  return (
    <section aria-label={t.preparation.preparer} className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      {preparation ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">{t.preparation.preparer}</dt>
            <dd className="font-medium" dir="ltr">
              {preparation.by.email}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-muted-foreground">{t.preparation.since}</dt>
            <dd>{formatDateTime(preparation.since, locale)}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">{t.preparation.notStarted}</p>
      )}

      {actions.has('start') ? (
        <div>
          <Button type="button" disabled={start.isPending} onClick={() => start.mutate(undefined, { onSuccess: (result) => onOutcome?.(result.outcome) })}>
            {start.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlayIcon aria-hidden />}
            {t.preparation.start}
          </Button>
        </div>
      ) : null}

      {actions.has('takeOver') && preparation ? (
        confirming ? (
          <div className="grid gap-2">
            <p className="text-sm">{t.preparation.takeOverConfirm(preparation.by.email)}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={takeOver.isPending}
                onClick={() =>
                  takeOver.mutate(undefined, {
                    onSuccess: (result) => onOutcome?.(result.outcome),
                    onSettled: () => setConfirming(false),
                  })
                }
              >
                {takeOver.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
                {t.preparation.confirm}
              </Button>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                {t.common.cancel}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            <p className="text-sm text-muted-foreground">{t.preparation.notPreparer}</p>
            <div>
              <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
                <UserRoundCogIcon aria-hidden />
                {t.preparation.takeOver}
              </Button>
            </div>
          </div>
        )
      ) : null}

      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {fulfillmentCodeMessage(locale, errorCode(failed))}
        </p>
      ) : null}
    </section>
  );
}
