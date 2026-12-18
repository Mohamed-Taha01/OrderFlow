import { zodResolver } from '@hookform/resolvers/zod';
import {
  type GoodsReceipt,
  type GoodsReceiptInput,
  goodsReceiptSchema,
  type VariantPick,
} from '@orderflow/shared';
import {
  CheckCircle2Icon,
  CheckIcon,
  Loader2Icon,
  NotebookPenIcon,
  PackageCheckIcon,
  PackageIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { type Path, useFieldArray, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorCode, errorFields } from '@/lib/error-messages';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useGoodsReceipt } from './api';
import { PageHeader } from '@/components/page-header';
import { SectionCard } from './components/section-card';
import { VariantPicker } from './components/variant-picker';
import { productCodeMessage, productMessages } from './messages';
import { rowLabel } from './variant-options';

type FormValues = GoodsReceiptInput;

const asNumber = (value: unknown) =>
  value === '' || value === undefined ? undefined : Number(value);

/**
 * US3: what arrived from a supplier, one line per variant, saved at once
 * (FR-022). Each line raises that variant's physical quantity.
 */
export function ReceiptPage() {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const receive = useGoodsReceipt();
  /** What the picker showed for each line, to name it in the list. */
  const [picked, setPicked] = useState<Record<string, VariantPick>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);

  const form = useForm<FormValues, unknown, GoodsReceipt>({
    resolver: zodResolver(goodsReceiptSchema),
    defaultValues: { note: '', lines: [] },
  });
  const lines = useFieldArray({
    control: form.control,
    name: 'lines',
    keyName: 'key',
  });
  const errors = form.formState.errors;
  const message = (code?: string) =>
    code ? productCodeMessage(locale, code) : undefined;

  function add(variant: VariantPick) {
    setSaved(null);
    if (form.getValues('lines').some((line) => line.variantId === variant.id)) {
      setNotice(t.receipt.alreadyAdded);
      return;
    }
    setNotice(null);
    setPicked((current) => ({ ...current, [variant.id]: variant }));
    lines.append({
      variantId: variant.id,
      quantity: undefined as unknown as number,
    });
  }

  const onSubmit = form.handleSubmit((input) =>
    receive.mutate(input, {
      onSuccess: (result) => {
        setSaved(result.movements);
        setPicked({});
        form.reset({ note: '', lines: [] });
      },
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          form.setError(field as Path<FormValues>, { message: code });
        }
      },
    }),
  );

  const generalError =
    receive.isError && Object.keys(errorFields(receive.error)).length === 0
      ? productCodeMessage(locale, errorCode(receive.error))
      : null;

  return (
    <form className="grid gap-6 *:min-w-0" onSubmit={onSubmit} noValidate>
      <PageHeader title={t.receipt.title} description={t.receipt.subtitle} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <SectionCard
          icon={PackageCheckIcon}
          title={t.receipt.lines}
          contentClassName="grid gap-4"
        >
          <div className="grid gap-2">
            <VariantPicker onPick={add} />
            {notice ? (
              <p className="text-sm text-destructive" role="status">
                {notice}
              </p>
            ) : null}
          </div>
          {lines.fields.length ? (
            <ul className="grid divide-y rounded-lg border">
              {lines.fields.map((line, index) => {
                const variant = picked[line.variantId];
                const options = variant ? rowLabel(variant) : '';
                const lineErrors = errors.lines?.[index];
                return (
                  <li
                    key={line.key}
                    className="flex flex-wrap items-start gap-3 p-3"
                  >
                    <span
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
                      aria-hidden
                    >
                      <PackageIcon className="size-4" />
                    </span>
                    <div className="grid min-w-40 flex-1 gap-0.5 text-sm">
                      <bdi
                        dir="ltr"
                        className="w-fit font-mono text-[0.8125rem] font-medium"
                      >
                        {variant?.sku}
                      </bdi>
                      <span className="text-muted-foreground">
                        {variant?.productName}
                        {options ? ` · ${options}` : ''}
                      </span>
                      {message(lineErrors?.variantId?.message) ? (
                        <span className="text-xs text-destructive">
                          {message(lineErrors?.variantId?.message)}
                        </span>
                      ) : null}
                    </div>
                    <div className="grid w-28 gap-1">
                      <Input
                        dir="ltr"
                        inputMode="numeric"
                        placeholder="0"
                        aria-label={`${t.stock.quantity} ${variant?.sku ?? ''}`.trim()}
                        aria-invalid={lineErrors?.quantity ? true : undefined}
                        {...form.register(`lines.${index}.quantity`, {
                          setValueAs: asNumber,
                        })}
                      />
                      {message(lineErrors?.quantity?.message) ? (
                        <span className="text-xs text-destructive">
                          {message(lineErrors?.quantity?.message)}
                        </span>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`${t.common.remove} ${variant?.sku ?? ''}`.trim()}
                      onClick={() => lines.remove(index)}
                    >
                      <Trash2Icon aria-hidden />
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t.receipt.empty}
            </p>
          )}
          {message(errors.lines?.root?.message ?? errors.lines?.message) ? (
            <p className="text-sm text-destructive">
              {message(errors.lines?.root?.message ?? errors.lines?.message)}
            </p>
          ) : null}
        </SectionCard>

        <aside className="lg:sticky lg:top-6">
          <SectionCard
            icon={NotebookPenIcon}
            title={t.receipt.details}
            contentClassName="grid gap-4"
          >
            <FormField
              id="note"
              label={t.receipt.note}
              hint={t.receipt.noteHint}
              error={message(errors.note?.message)}
              {...form.register('note')}
            />
            <div className="flex items-center justify-between border-t pt-3 text-sm">
              <span className="text-muted-foreground">{t.receipt.count}</span>
              <span className="font-semibold tabular-nums">
                {formatNumber(lines.fields.length, locale)}
              </span>
            </div>
          </SectionCard>
        </aside>
      </div>

      {generalError ? (
        <Alert variant="destructive">
          <AlertDescription>{generalError}</AlertDescription>
        </Alert>
      ) : null}
      {saved !== null ? (
        <Alert role="status">
          <CheckCircle2Icon aria-hidden />
          <AlertDescription>{t.receipt.saved(saved)}</AlertDescription>
        </Alert>
      ) : null}
      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end border-t bg-background/90 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <Button type="submit" disabled={receive.isPending} className="min-w-36">
          {receive.isPending ? (
            <Loader2Icon className="animate-spin" aria-hidden />
          ) : (
            <CheckIcon aria-hidden />
          )}
          {receive.isPending ? t.common.saving : t.receipt.submit}
        </Button>
      </div>
    </form>
  );
}
