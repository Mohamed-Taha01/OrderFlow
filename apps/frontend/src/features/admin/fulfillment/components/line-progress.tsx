import type { LineProgressView, PreparationOutcome } from '@orderflow/shared';
import { Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorCode } from '@/lib/error-messages';
import { formatDateTime } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { usePackLine, useReviewLine } from '../api';
import { fulfillmentCodeMessage, fulfillmentMessages } from '../messages';

/**
 * Week 9 US2 and US3: a line's review and packing (specs/009-fulfillment-close).
 * Each step shows who did it and when, or a button when `lineActions` allows
 * it. The only review result is "passed" (E-20); the server decides.
 */
export function LineProgress({
  orderId,
  lineId,
  review,
  packing,
  canReview,
  canPack,
  differentReviewer,
  onOutcome,
}: {
  orderId: string;
  lineId: string;
  review: LineProgressView | null;
  packing: LineProgressView | null;
  canReview: boolean;
  canPack: boolean;
  /** The store wants a reviewer other than the preparer, and the viewer prepares it. */
  differentReviewer: boolean;
  onOutcome?: (outcome: PreparationOutcome) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = fulfillmentMessages(locale);
  const reviewing = useReviewLine(orderId);
  const packingLine = usePackLine(orderId);

  async function run(action: typeof reviewing | typeof packingLine, other: typeof reviewing) {
    other.reset();
    action.reset();
    try {
      const result = await action.mutateAsync({ lineId });
      onOutcome?.(result.outcome);
    } catch {
      // Shown below.
    }
  }

  const done = (step: LineProgressView) => (
    <>
      <span dir="ltr">{t.preparation.by(step.by.email)}</span> · {formatDateTime(step.at, locale)}
    </>
  );
  const failed = reviewing.error ?? packingLine.error;

  return (
    <div className="grid gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {review ? (
          <p>
            <span className="font-medium">{t.progress.reviewed}</span> · {done(review)}
          </p>
        ) : (
          <p className="text-muted-foreground">{t.progress.notReviewed}</p>
        )}
        {canReview ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={reviewing.isPending}
            onClick={() => void run(reviewing, packingLine)}
          >
            {reviewing.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {reviewing.isPending ? t.progress.reviewing : t.progress.review}
          </Button>
        ) : null}
      </div>
      {!review && differentReviewer ? (
        <p className="text-xs text-muted-foreground">{t.progress.differentReviewer}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {packing ? (
          <p>
            <span className="font-medium">{t.progress.packed}</span> · {done(packing)}
          </p>
        ) : (
          <p className="text-muted-foreground">{t.progress.notPacked}</p>
        )}
        {canPack ? (
          <Button
            type="button"
            size="sm"
            disabled={packingLine.isPending}
            onClick={() => void run(packingLine, reviewing)}
          >
            {packingLine.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : null}
            {packingLine.isPending ? t.progress.packing : t.progress.pack}
          </Button>
        ) : null}
      </div>
      {failed ? (
        <p role="alert" className="text-destructive">
          {fulfillmentCodeMessage(locale, errorCode(failed))}
        </p>
      ) : null}
    </div>
  );
}
