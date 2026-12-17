import {
  type UpdateVariantInput,
  updateVariantSchema,
  type VariantDetail,
} from '@orderflow/shared';
import { type Path, useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import { useDeleteVariant, useUpdateVariant } from '../api';
import { productCodeMessage, productMessages } from '../messages';

type FormValues = {
  sku: string;
  size: string;
  color: string;
  priceOverride: string;
};

/**
 * US6: one variant's SKU, own price, and status. Size and color are fixed
 * once it has history, and then it can be archived but not deleted (FR-010, FR-012).
 */
export function VariantEditor({
  variant,
  onDone,
}: {
  variant: VariantDetail;
  onDone: () => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const update = useUpdateVariant();
  const remove = useDeleteVariant();
  const form = useForm<FormValues>({
    defaultValues: {
      sku: variant.sku,
      size: variant.size ?? '',
      color: variant.color ?? '',
      priceOverride: variant.priceOverride ?? '',
    },
  });
  const errors = form.formState.errors;
  const message = (code?: string) =>
    code ? productCodeMessage(locale, code) : undefined;
  const failed = [update, remove].find((m) => m.isError)?.error;
  const failure =
    failed && Object.keys(errorFields(failed)).length === 0
      ? productCodeMessage(locale, errorCode(failed))
      : null;

  const onSubmit = form.handleSubmit((values) => {
    const input: UpdateVariantInput = {
      sku: values.sku,
      priceOverride: values.priceOverride.trim() ? values.priceOverride : null,
      // Size and color are sent only while they can still change.
      ...(variant.hasHistory ? {} : { size: values.size, color: values.color }),
    };
    const parsed = updateVariantSchema.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(issue.path.join('.') as Path<FormValues>, {
          message: issue.message,
        });
      }
      return;
    }
    update.mutate(
      { id: variant.id, ...parsed.data },
      {
        onSuccess: onDone,
        onError: (error) => {
          for (const [field, code] of Object.entries(errorFields(error))) {
            form.setError(field as Path<FormValues>, { message: code });
          }
        },
      },
    );
  });

  return (
    <form
      className="grid gap-4"
      onSubmit={onSubmit}
      noValidate
      aria-label={`${t.common.edit} ${variant.sku}`}
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <FormField
          id={`v-sku-${variant.id}`}
          label={t.form.sku}
          dir="ltr"
          error={message(errors.sku?.message)}
          {...form.register('sku')}
        />
        <FormField
          id={`v-size-${variant.id}`}
          label={t.form.size}
          disabled={variant.hasHistory}
          error={message(errors.size?.message)}
          {...form.register('size')}
        />
        <FormField
          id={`v-color-${variant.id}`}
          label={t.form.color}
          disabled={variant.hasHistory}
          error={message(errors.color?.message)}
          {...form.register('color')}
        />
        <FormField
          id={`v-price-${variant.id}`}
          label={t.form.ownPrice}
          hint={t.form.ownPriceHint}
          dir="ltr"
          inputMode="decimal"
          error={message(errors.priceOverride?.message)}
          {...form.register('priceOverride')}
        />
      </div>
      {variant.hasHistory ? (
        <p className="text-xs text-muted-foreground">{t.detail.hasHistory}</p>
      ) : null}
      {failure ? (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={update.isPending}
            onClick={() =>
              update.mutate({
                id: variant.id,
                status:
                  variant.status === 'Archived' ? 'Published' : 'Archived',
              })
            }
          >
            {variant.status === 'Archived'
              ? t.common.restore
              : t.common.archive}
          </Button>
          {variant.hasHistory ? null : (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(t.common.confirmDelete))
                  remove.mutate(variant.id, { onSuccess: onDone });
              }}
            >
              {t.common.delete}
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onDone}>
            {t.common.cancel}
          </Button>
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? t.common.saving : t.common.save}
          </Button>
        </div>
      </div>
    </form>
  );
}
