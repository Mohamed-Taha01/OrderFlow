import {
  MANUAL_LINE_MAX_QUANTITY,
  type ManualOrderQuoteLine,
} from '@orderflow/shared';
import { ImageOffIcon, Trash2Icon } from 'lucide-react';
import { type FieldArrayWithId, type UseFormReturn } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { orderCodeMessage, orderMessages } from '../messages';
import type {
  LineDisplay,
  OrderFormInput,
  OrderFormOutput,
} from '../order-form-model';

type Form = UseFormReturn<OrderFormInput, unknown, OrderFormOutput>;

/**
 * The order's lines (FR-014, FR-016): quantity 1–999, an optional manual
 * price that needs its reason, and remove. Prices beside each line come from
 * the store's quote, never from a sum in the browser.
 */
export function OrderLinesEditor({
  form,
  fields,
  displays,
  quoted,
  onRemove,
}: {
  form: Form;
  fields: FieldArrayWithId<OrderFormInput, 'lines', 'key'>[];
  displays: Map<string, LineDisplay>;
  quoted: (ManualOrderQuoteLine | undefined)[];
  onRemove: (index: number) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale);
  const errors = form.formState.errors.lines;
  const message = (code: string | undefined) =>
    code ? orderCodeMessage(locale, code) : undefined;

  if (fields.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {t.form.noLines}
      </p>
    );
  }

  return (
    <ul className="grid gap-3">
      {fields.map((field, index) => {
        const display = displays.get(field.id ?? field.variantId);
        const manual = form.watch(`lines.${index}.unitPrice`) !== null;
        const quote = quoted[index];
        const lineErrors = errors?.[index];
        const options = display
          ? [display.size, display.color].filter(Boolean).join(' / ')
          : '';
        const id = `line-${field.key}`;
        const lineError = message(
          lineErrors?.variantId?.message ?? lineErrors?.id?.message,
        );
        return (
          <li
            key={field.key}
            className="grid gap-3 rounded-lg border p-3"
            aria-label={display?.productName}
          >
            <div className="flex items-start gap-3">
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted"
                aria-hidden
              >
                <ImageOffIcon className="size-4 text-muted-foreground" />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{display?.productName}</span>
                <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  {options ? <span>{options}</span> : null}
                  <span dir="ltr">{display?.sku}</span>
                  {quote?.available !== null &&
                  quote?.available !== undefined ? (
                    <span>
                      {t.form.available(formatNumber(quote.available, locale))}
                    </span>
                  ) : null}
                  {quote?.problem === 'not_for_sale' ? (
                    <span>{t.detail.notForSale}</span>
                  ) : null}
                </span>
                {lineError ? (
                  <span className="text-sm text-destructive">{lineError}</span>
                ) : null}
              </div>
              <div className="text-end text-sm font-medium whitespace-nowrap">
                {quote?.lineTotal ? formatMoney(quote.lineTotal, locale) : null}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${t.common.remove} ${display?.productName ?? ''}`.trim()}
                onClick={() => onRemove(index)}
              >
                <Trash2Icon aria-hidden />
              </Button>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <div className="grid w-24 gap-1">
                <Label htmlFor={`${id}-qty`}>{t.form.quantity}</Label>
                <Input
                  id={`${id}-qty`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MANUAL_LINE_MAX_QUANTITY}
                  aria-invalid={lineErrors?.quantity ? true : undefined}
                  {...form.register(`lines.${index}.quantity`, {
                    valueAsNumber: true,
                  })}
                />
                {lineErrors?.quantity ? (
                  <span className="text-xs text-destructive">
                    {message(lineErrors.quantity.message)}
                  </span>
                ) : null}
              </div>
              <div className="grid gap-1">
                <span className="text-sm font-medium">{t.form.unitPrice}</span>
                <span className="flex h-9 items-center text-sm">
                  {quote?.catalogUnitPrice
                    ? formatMoney(quote.catalogUnitPrice, locale)
                    : display?.savedUnitPrice
                      ? formatMoney(display.savedUnitPrice, locale)
                      : t.common.none}
                </span>
              </div>
              <div className="flex h-9 items-center gap-2 self-end">
                <Checkbox
                  id={`${id}-manual`}
                  checked={manual}
                  onCheckedChange={(checked) => {
                    form.setValue(
                      `lines.${index}.unitPrice`,
                      checked === true ? '' : null,
                      { shouldDirty: true },
                    );
                    if (checked !== true)
                      form.setValue(`lines.${index}.priceReason`, null, {
                        shouldDirty: true,
                      });
                  }}
                />
                <Label htmlFor={`${id}-manual`}>{t.form.manualPrice}</Label>
              </div>
            </div>
            {manual ? (
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-price`}>{t.form.unitPrice}</Label>
                  <Input
                    id={`${id}-price`}
                    inputMode="decimal"
                    dir="ltr"
                    aria-invalid={lineErrors?.unitPrice ? true : undefined}
                    {...form.register(`lines.${index}.unitPrice`)}
                  />
                  {lineErrors?.unitPrice ? (
                    <span className="text-xs text-destructive">
                      {message(lineErrors.unitPrice.message)}
                    </span>
                  ) : null}
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-reason`}>{t.form.priceReason}</Label>
                  <Input
                    id={`${id}-reason`}
                    aria-invalid={lineErrors?.priceReason ? true : undefined}
                    {...form.register(`lines.${index}.priceReason`)}
                  />
                  {lineErrors?.priceReason ? (
                    <span className="text-xs text-destructive">
                      {message(lineErrors.priceReason.message)}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
