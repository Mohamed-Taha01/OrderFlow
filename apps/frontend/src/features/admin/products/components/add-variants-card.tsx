import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AddVariants,
  addVariantsSchema,
  pairKey,
  type ProductDetail,
  suggestSkus,
  variantPairs,
} from '@orderflow/shared';
import { PlusSquareIcon } from 'lucide-react';
import { useState } from 'react';
import {
  type Path,
  type Resolver,
  useFieldArray,
  useForm,
} from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import { useAddVariants } from '../api';
import { productCodeMessage, productMessages } from '../messages';
import { splitOptions } from '../variant-options';
import { SectionCard } from './section-card';
import { VariantGrid, type VariantRow } from './variant-grid';

type FormValues = { variants: VariantRow[] };

const resolver = zodResolver(addVariantsSchema) as unknown as Resolver<
  FormValues,
  unknown,
  AddVariants
>;

/**
 * FR-006: new sizes or colors on an existing product. Only pairs the product
 * does not have yet become rows; current variants keep their stock and history.
 */
export function AddVariantsCard({
  product,
  showOpening,
}: {
  product: ProductDetail;
  showOpening: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const add = useAddVariants(product.id);
  const [sizesText, setSizesText] = useState('');
  const [colorsText, setColorsText] = useState('');
  const [removed] = useState(() => new Set<string>());
  const form = useForm<FormValues, unknown, AddVariants>({
    resolver,
    defaultValues: { variants: [] },
  });
  const rows = useFieldArray({ control: form.control, name: 'variants' });
  const errors = form.formState.errors;

  function rebuild(sizes: string, colors: string) {
    // The product's own sizes and colors join the new ones, so a new color gets every size.
    const known = (
      pick: (v: ProductDetail['variants'][number]) => string | null,
    ) =>
      product.variants
        .map(pick)
        .filter((value): value is string => Boolean(value));
    const newSizes = splitOptions(sizes);
    const newColors = splitOptions(colors);
    if (!newSizes.length && !newColors.length) return rows.replace([]);
    const existing = new Set(
      product.variants.map((variant) => pairKey(variant)),
    );
    const current = new Map(
      form.getValues('variants').map((row) => [pairKey(row), row]),
    );
    const pairs = variantPairs(
      [...known((v) => v.size), ...newSizes],
      [...known((v) => v.color), ...newColors],
    ).filter(
      (pair) =>
        // Only pairs with a new size or color: a pair left out when the product was made stays out.
        (isNew(newSizes, pair.size) || isNew(newColors, pair.color)) &&
        !existing.has(pairKey(pair)) &&
        !removed.has(pairKey(pair)),
    );
    // Never suggest a SKU the product already uses.
    const skus = suggestSkus(
      product.name,
      pairs,
      product.variants.map((variant) => variant.sku),
    );
    rows.replace(
      pairs.map((pair, index) => {
        const previous = current.get(pairKey(pair));
        // A suggestion that clashes with an existing SKU comes back as a 409 on its own row.
        return previous ?? { ...pair, sku: skus[index], priceOverride: null };
      }),
    );
  }

  const onSubmit = form.handleSubmit((input) =>
    add.mutate(input, {
      onSuccess: () => {
        setSizesText('');
        setColorsText('');
        removed.clear();
        form.reset({ variants: [] });
      },
      onError: (error) => {
        for (const [field, code] of Object.entries(errorFields(error))) {
          form.setError(field as Path<FormValues>, { message: code });
        }
      },
    }),
  );

  const generalError =
    add.isError && Object.keys(errorFields(add.error)).length === 0
      ? productCodeMessage(locale, errorCode(add.error))
      : null;

  return (
    <SectionCard
      icon={PlusSquareIcon}
      title={t.detail.addOptions}
      description={t.detail.addOptionsHint}
    >
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="add-sizes"
            label={t.form.sizes}
            hint={t.form.sizesHint}
            value={sizesText}
            onChange={(event) => {
              setSizesText(event.target.value);
              rebuild(event.target.value, colorsText);
            }}
          />
          <FormField
            id="add-colors"
            label={t.form.colors}
            hint={t.form.colorsHint}
            value={colorsText}
            onChange={(event) => {
              setColorsText(event.target.value);
              rebuild(sizesText, event.target.value);
            }}
          />
        </div>
        {rows.fields.length ? (
          <>
            <VariantGrid
              rows={rows.fields}
              register={form.register}
              errors={errors}
              showOpening={showOpening}
              basePrice={product.basePrice}
              onRemove={(index) => {
                removed.add(pairKey(form.getValues(`variants.${index}`)));
                rows.remove(index);
              }}
            />
            {generalError ? (
              <Alert variant="destructive">
                <AlertDescription>{generalError}</AlertDescription>
              </Alert>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={add.isPending}>
                {add.isPending ? t.common.saving : t.detail.addVariants}
              </Button>
            </div>
          </>
        ) : null}
      </form>
    </SectionCard>
  );
}

/** Whether `value` is one of the options just typed, ignoring case and spaces. */
function isNew(typed: string[], value: string | null): boolean {
  const key = value?.trim().toLowerCase();
  return (
    Boolean(key) && typed.some((option) => option.trim().toLowerCase() === key)
  );
}
