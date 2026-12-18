import {
  type ProductDetail,
  type UpdateProduct,
  type UpdateProductInput,
  updateProductSchema,
} from '@orderflow/shared';
import { PencilLineIcon } from 'lucide-react';
import { useState } from 'react';
import { type Path, useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import { useDeleteProduct, useUpdateProduct } from '../api';
import { productCodeMessage, productMessages } from '../messages';
import { CategorySelect } from './category-select';
import { textareaClass } from '@/components/field-styles';
import { SectionCard } from './section-card';

type FormValues = {
  name: string;
  description: string;
  basePrice: string;
  categoryId: string;
};

/**
 * US6: the product's name, text, category, and base price; archive or
 * restore; delete only while no variant has history (FR-009, FR-012).
 */
export function ProductEditCard({ product }: { product: ProductDetail }) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const navigate = useNavigate();
  const update = useUpdateProduct(product.id);
  const remove = useDeleteProduct();
  const [saved, setSaved] = useState(false);
  const anyHistory = product.variants.some((variant) => variant.hasHistory);

  const form = useForm<FormValues>({
    defaultValues: {
      name: product.name,
      description: product.description ?? '',
      basePrice: product.basePrice,
      categoryId: product.categoryId ?? '',
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    const input: UpdateProductInput = {
      ...values,
      categoryId: values.categoryId || null,
    };
    const parsed = updateProductSchema.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(issue.path.join('.') as Path<FormValues>, {
          message: issue.message,
        });
      }
      return;
    }
    setSaved(false);
    update.mutate(parsed.data satisfies UpdateProduct, {
      onSuccess: () => setSaved(true),
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          form.setError(field as Path<FormValues>, { message: code });
        }
      },
    });
  });

  const categoryId = useWatch({ control: form.control, name: 'categoryId' });
  const errors = form.formState.errors;
  const message = (code?: string) =>
    code ? productCodeMessage(locale, code) : undefined;
  const failed = [update, remove].find((m) => m.isError)?.error;
  const failure =
    failed && Object.keys(errorFields(failed)).length === 0
      ? productCodeMessage(locale, errorCode(failed))
      : null;

  return (
    <SectionCard icon={PencilLineIcon} title={t.detail.product}>
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        <FormField
          id="edit-name"
          label={t.form.name}
          error={message(errors.name?.message)}
          {...form.register('name')}
        />
        <FormField
          id="edit-basePrice"
          label={t.form.basePrice}
          dir="ltr"
          inputMode="decimal"
          error={message(errors.basePrice?.message)}
          {...form.register('basePrice')}
        />
        <div className="grid gap-1.5">
          <Label htmlFor="edit-description">{t.form.description}</Label>
          <textarea
            id="edit-description"
            rows={3}
            className={textareaClass}
            {...form.register('description')}
          />
        </div>
        <div>
          <CategorySelect
            mode="field"
            value={categoryId}
            onChange={(id) =>
              form.setValue('categoryId', id, { shouldDirty: true })
            }
          />
        </div>
        {failure ? (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        ) : null}
        {saved ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t.detail.saved}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={update.isPending}
              onClick={() =>
                update.mutate({
                  status:
                    product.status === 'Archived' ? 'Published' : 'Archived',
                })
              }
            >
              {product.status === 'Archived'
                ? t.common.restore
                : t.common.archive}
            </Button>
            {anyHistory ? null : (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(t.common.confirmDelete)) {
                    remove.mutate(product.id, {
                      onSuccess: () => navigate('/products', { replace: true }),
                    });
                  }
                }}
              >
                {t.detail.deleteProduct}
              </Button>
            )}
          </div>
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? t.common.saving : t.common.save}
          </Button>
        </div>
        {anyHistory ? (
          <p className="text-xs text-muted-foreground">
            {t.detail.productHasHistory}
          </p>
        ) : null}
      </form>
    </SectionCard>
  );
}
