import { CircleAlertIcon, RotateCwIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import { orderCodeMessage, orderMessages } from '../messages';

/**
 * The failed state every confirmation panel shares (FR-035): the reason and a
 * retry. A stale order already shows its current version (api.ts), so the
 * text asks the member to look again.
 */
export function ActionError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const code = errorCode(error);
  const fields = Object.values(errorFields(error));
  const text =
    code === 'order_stale'
      ? t.actions.stale
      : code === 'invalid_input' && fields.length > 0
        ? orderCodeMessage(locale, fields[0])
        : orderCodeMessage(locale, code);
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlertIcon aria-hidden />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{text}</span>
        {onRetry && code !== 'order_stale' ? (
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RotateCwIcon aria-hidden />
            {t.common.retry}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
