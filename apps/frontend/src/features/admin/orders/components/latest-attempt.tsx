import type { ContactAttemptView } from '@orderflow/shared';
import { formatDateTime } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { orderMessages } from '../messages';

/** US4: the newest call: result, who made it, when (store time), and the note (FR-007). */
export function LatestAttempt({
  attempt,
}: {
  attempt: ContactAttemptView | null;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  return (
    <section
      aria-label={t.actions.latest}
      className="grid gap-1 rounded-lg bg-muted/50 p-3 text-sm"
    >
      <h3 className="text-xs font-medium text-muted-foreground">
        {t.actions.latest}
      </h3>
      {attempt ? (
        <>
          <p className="font-medium">{t.results[attempt.result]}</p>
          <p className="text-xs text-muted-foreground">
            <span dir="ltr">{attempt.by.email}</span>
            {' · '}
            {formatDateTime(attempt.at, locale)}
          </p>
          {attempt.notes ? <p>{attempt.notes}</p> : null}
        </>
      ) : (
        <p className="text-muted-foreground">{t.actions.noAttempt}</p>
      )}
    </section>
  );
}
