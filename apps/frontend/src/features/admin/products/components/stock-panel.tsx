import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AdjustmentInput,
  adjustmentSchema,
  type OpeningBalanceInput,
  openingBalanceSchema,
} from '@orderflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorCode, errorFields } from '@/lib/error-messages';
import { formatDateTime, formatNumber } from '@/lib/format';
import { type Locale, useUiStore } from '@/stores/ui-store';
import { useAdjustStock, useOpeningBalance, useVariantStock } from '../api';
import { productCodeMessage, productMessages } from '../messages';
import { Pager } from '@/components/pager';

const asNumber = (value: unknown) =>
  value === '' || value === undefined ? undefined : Number(value);

/**
 * US2 and US7: one variant's balance and movement history (FR-023, FR-024),
 * with the opening balance for a variant that has no movement yet and an
 * adjustment, each only for a member who holds its permission.
 */
export function StockPanel({
  variantId,
  canOpen,
  canAdjust,
}: {
  variantId: string;
  /** `inventory.receive`, and the variant has no opening and no history. */
  canOpen: boolean;
  /** `inventory.adjust`. */
  canAdjust: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const [page, setPage] = useState(1);
  const stock = useVariantStock(variantId, page);

  if (stock.isPending) return <PageLoading />;
  if (stock.isError) return <PageError onRetry={() => void stock.refetch()} />;
  const data = stock.data;
  const hasMovements = data.movements.total > 0;

  return (
    <section
      className="grid grid-cols-[minmax(0,1fr)] gap-4"
      aria-label={t.stock.title(data.sku)}
    >
      <h3 className="font-semibold" dir="auto">
        {t.stock.title(data.sku)}
      </h3>
      <dl className="grid grid-cols-3 gap-3">
        {(
          [
            [t.detail.physical, data.physical],
            [t.detail.reserved, data.reserved],
            [t.detail.available, data.available],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold">
              {formatNumber(value, locale)}
            </dd>
          </div>
        ))}
      </dl>

      {canOpen && !hasMovements ? (
        <OpeningForm variantId={variantId} locale={locale} />
      ) : null}
      {canAdjust ? <AdjustForm variantId={variantId} locale={locale} /> : null}

      <h4 className="text-sm font-medium">{t.stock.history}</h4>
      {hasMovements ? (
        <div className="relative overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-start font-medium">
                  {t.stock.type}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t.stock.quantity}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t.stock.reason}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t.stock.by}
                </th>
                <th className="px-3 py-2 text-start font-medium">
                  {t.stock.at}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.movements.items.map((movement) => (
                <tr key={movement.id} className="border-t">
                  <td className="px-3 py-2">
                    {t.stock.types[movement.type]}
                    {movement.referenceType === 'GoodsReceipt' &&
                    movement.referenceId ? (
                      <span
                        className="block text-xs text-muted-foreground"
                        title={movement.referenceId}
                      >
                        {t.stock.receipt} {movement.referenceId.slice(0, 8)}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-medium" dir="ltr">
                    {movement.quantity > 0 ? '+' : ''}
                    {formatNumber(movement.quantity, locale)}
                  </td>
                  <td className="px-3 py-2" dir="auto">
                    {movement.reason}
                  </td>
                  <td className="px-3 py-2">
                    <bdi dir="ltr">{movement.createdBy.email}</bdi>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatDateTime(movement.createdAt, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.stock.emptyHistory}</p>
      )}
      <Pager
        page={data.movements.page}
        pages={Math.max(
          1,
          Math.ceil(data.movements.total / data.movements.pageSize),
        )}
        onPage={setPage}
        labels={t.common}
      />
    </section>
  );
}

function serverError(locale: Locale, error: unknown): string | null {
  if (!error) return null;
  const fields = Object.values(errorFields(error));
  return productCodeMessage(locale, fields[0] ?? errorCode(error));
}

function OpeningForm({
  variantId,
  locale,
}: {
  variantId: string;
  locale: Locale;
}) {
  const t = productMessages(locale);
  const opening = useOpeningBalance(variantId);
  const form = useForm<OpeningBalanceInput>({
    resolver: zodResolver(openingBalanceSchema),
  });
  const fieldError = form.formState.errors.quantity?.message;
  const failed = serverError(locale, opening.error);

  return (
    <form
      className="grid gap-3 rounded-lg border p-3"
      noValidate
      onSubmit={form.handleSubmit((input) =>
        opening.mutate(input, { onSuccess: () => form.reset() }),
      )}
    >
      <FormField
        id={`opening-${variantId}`}
        label={t.stock.opening}
        hint={t.stock.openingHint}
        dir="ltr"
        inputMode="numeric"
        error={fieldError ? productCodeMessage(locale, fieldError) : undefined}
        {...form.register('quantity', { setValueAs: asNumber })}
      />
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{failed}</AlertDescription>
        </Alert>
      ) : null}
      <div>
        <Button type="submit" disabled={opening.isPending}>
          {opening.isPending ? t.common.saving : t.stock.setOpening}
        </Button>
      </div>
    </form>
  );
}

function AdjustForm({
  variantId,
  locale,
}: {
  variantId: string;
  locale: Locale;
}) {
  const t = productMessages(locale);
  const adjust = useAdjustStock(variantId);
  const form = useForm<AdjustmentInput>({
    resolver: zodResolver(adjustmentSchema),
  });
  const errors = form.formState.errors;
  const failed = serverError(locale, adjust.error);
  const message = (code?: string) =>
    code ? productCodeMessage(locale, code) : undefined;

  return (
    <form
      className="grid gap-3 rounded-lg border p-3"
      noValidate
      onSubmit={form.handleSubmit((input) =>
        adjust.mutate(input, { onSuccess: () => form.reset() }),
      )}
    >
      <p className="text-sm font-medium">{t.stock.adjust}</p>
      <p className="text-xs text-muted-foreground">{t.stock.adjustHint}</p>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <FormField
          id={`adjust-quantity-${variantId}`}
          label={t.stock.adjustQuantity}
          dir="ltr"
          inputMode="numeric"
          error={message(errors.quantity?.message)}
          {...form.register('quantity', { setValueAs: asNumber })}
        />
        <FormField
          id={`adjust-reason-${variantId}`}
          label={t.stock.reason}
          error={message(errors.reason?.message)}
          {...form.register('reason')}
        />
      </div>
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{failed}</AlertDescription>
        </Alert>
      ) : null}
      <div>
        <Button type="submit" variant="outline" disabled={adjust.isPending}>
          {adjust.isPending ? t.common.saving : t.stock.adjust}
        </Button>
      </div>
    </form>
  );
}
