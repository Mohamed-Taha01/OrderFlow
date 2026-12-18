import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CreateProduct,
  type CreateProductInput,
  createProductSchema,
  pairKey,
  suggestSkus,
  variantPairs,
} from '@orderflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  FileTextIcon,
  ImagesIcon,
  Layers3Icon,
  ListChecksIcon,
  Loader2Icon,
} from 'lucide-react';
import { useState } from 'react';
import {
  type Path,
  type Resolver,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form';
import { useNavigate } from 'react-router';
import { FormField } from '@/components/form-field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorCode, errorFields } from '@/lib/error-messages';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { productKeys, uploadImage, useCreateProduct } from './api';
import { CategorySelect } from './components/category-select';
import { textareaClass } from '@/components/field-styles';
import { PageHeader } from '@/components/page-header';
import { PhotoPicker } from './components/photo-picker';
import { SectionCard } from './components/section-card';
import { VariantGrid, type VariantRow } from './components/variant-grid';
import { productCodeMessage, productMessages } from './messages';
import {
  matchColor,
  productColorList,
  type StagedPhoto,
} from './staged-photos';
import { splitOptions } from './variant-options';

function singleRow(): VariantRow[] {
  const [pair] = variantPairs([], []);
  return [{ ...pair, sku: suggestSkus('', [pair])[0], priceOverride: null }];
}

/** The grid holds narrower rows than the schema accepts (size and color always set, price as text). */
type FormValues = Omit<CreateProductInput, 'variants'> & {
  variants: VariantRow[];
};

// Every FormValues is a valid schema input, so the schema's resolver fits the form.
const resolver = zodResolver(createProductSchema) as unknown as Resolver<
  FormValues,
  unknown,
  CreateProduct
>;

/** Where the product page learns which picked photos did not upload. */
export interface CreatedProductState {
  photoFailures?: string[];
}

/**
 * The whole product on one page: details, one variant per size and color
 * pair with a suggested SKU, own price, and (with `inventory.receive`)
 * opening stock, then its photos per color (FR-004, FR-005, FR-015, FR-021).
 *
 * The product, variants, and openings are saved in one transaction. Photos
 * need the product's id, so they upload right after it, one by one in the
 * order shown. A photo that fails does not undo the product: the product
 * page names it, next to the photo uploader.
 */
export function ProductFormPage({ canSetOpening }: { canSetOpening: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const navigate = useNavigate();
  const create = useCreateProduct();
  const queryClient = useQueryClient();
  const [photos, setPhotos] = useState<StagedPhoto[]>([]);
  const [photoError, setPhotoError] = useState(false);
  /** Set while picked photos upload after the product was created. */
  const [uploading, setUploading] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [sizesText, setSizesText] = useState('');
  const [colorsText, setColorsText] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  /** Pairs the person removed stay removed while they edit the lists. */
  const [removed] = useState(() => new Set<string>());
  /** The SKU each pair was last suggested, to follow name changes until edited by hand. */
  const [suggested] = useState(() => new Map<string, string>());

  const form = useForm<FormValues, unknown, CreateProduct>({
    resolver,
    // No sizes and no colors yet: one variant with neither (FR-004).
    defaultValues: {
      name: '',
      description: '',
      basePrice: '',
      variants: singleRow(),
    },
  });
  const { errors } = form.formState;
  const variants = useFieldArray({ control: form.control, name: 'variants' });
  const rows = useWatch({ control: form.control, name: 'variants' });
  const colors = productColorList(rows ?? []);

  /** Rebuilds the grid from the lists, keeping what was typed in rows that stay. */
  function rebuild(sizes: string, colors: string) {
    const current = new Map(
      form.getValues('variants').map((row) => [pairKey(row), row]),
    );
    const pairs = variantPairs(
      splitOptions(sizes),
      splitOptions(colors),
    ).filter((pair) => !removed.has(pairKey(pair)));
    const skus = suggestSkus(form.getValues('name'), pairs);
    const rows = pairs.map((pair, index) => {
      const key = pairKey(pair);
      const previous = current.get(key);
      const followsSuggestion =
        !previous || previous.sku === suggested.get(key);
      suggested.set(key, skus[index]);
      return previous
        ? {
            ...previous,
            size: pair.size,
            color: pair.color,
            sku: followsSuggestion ? skus[index] : previous.sku,
          }
        : {
            sku: skus[index],
            size: pair.size,
            color: pair.color,
            priceOverride: null,
          };
    });
    variants.replace(rows);
  }

  const photosValid = () =>
    photos.every((photo) => matchColor(colors, photo.color) !== undefined);

  const save = form.handleSubmit(async (input) => {
    if (!photosValid()) return;
    let product;
    try {
      product = await create.mutateAsync({ ...input, categoryId });
    } catch (error) {
      for (const [field, code] of Object.entries(errorFields(error))) {
        form.setError(field as Path<FormValues>, { message: code });
      }
      return;
    }
    const failures: string[] = [];
    setUploading({ done: 0, total: photos.length });
    for (const [index, photo] of photos.entries()) {
      try {
        await uploadImage(
          product.id,
          photo.file,
          matchColor(colors, photo.color) ?? null,
        );
      } catch {
        failures.push(photo.file.name);
      }
      setUploading({ done: index + 1, total: photos.length });
    }
    if (photos.length) {
      await queryClient.invalidateQueries({
        queryKey: productKeys.detail(product.id),
      });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    }
    const state: CreatedProductState = failures.length
      ? { photoFailures: failures }
      : {};
    navigate(`/products/${product.id}`, { state });
  });

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    setPhotoError(!photosValid());
    void save(event);
  };
  const busy = create.isPending || uploading !== null;

  const fieldError = (field: 'name' | 'description' | 'basePrice') =>
    errors[field]?.message
      ? productCodeMessage(locale, errors[field]?.message)
      : undefined;
  const generalError =
    create.isError && Object.keys(errorFields(create.error)).length === 0
      ? productCodeMessage(locale, errorCode(create.error))
      : null;
  const listError = errors.variants?.root?.message ?? errors.variants?.message;

  const basePrice = useWatch({ control: form.control, name: 'basePrice' });
  const openingTotal = (rows ?? []).reduce((sum, row) => {
    const n = Number(row.openingQuantity);
    return Number.isInteger(n) && n > 0 ? sum + n : sum;
  }, 0);
  const pictured = new Set(
    photos.flatMap((photo) => matchColor(colors, photo.color) ?? []),
  );
  const missingColors = colors.filter((color) => !pictured.has(color)).length;

  return (
    <form className="grid gap-6 *:min-w-0" onSubmit={onSubmit} noValidate>
      <PageHeader
        back={{ to: '/products', label: t.detail.back }}
        title={t.form.newTitle}
        description={t.form.newHint}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="grid min-w-0 gap-6">
          <SectionCard
            icon={FileTextIcon}
            title={t.form.details}
            description={t.form.detailsHint}
          >
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <FormField
                id="name"
                label={t.form.name}
                error={fieldError('name')}
                {...form.register('name', {
                  onChange: () => rebuild(sizesText, colorsText),
                })}
              />
              <div className="grid content-start gap-1.5">
                <Label htmlFor="basePrice">{t.form.basePrice}</Label>
                <div className="relative" dir="ltr">
                  <Input
                    id="basePrice"
                    dir="ltr"
                    inputMode="decimal"
                    placeholder="0.00"
                    className="pe-11"
                    aria-invalid={fieldError('basePrice') ? true : undefined}
                    aria-describedby={
                      fieldError('basePrice') ? 'basePrice-error' : undefined
                    }
                    {...form.register('basePrice')}
                  />
                  <span
                    className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-muted-foreground"
                    aria-hidden
                  >
                    {t.common.egp}
                  </span>
                </div>
                {fieldError('basePrice') ? (
                  <p id="basePrice-error" className="text-sm text-destructive">
                    {fieldError('basePrice')}
                  </p>
                ) : null}
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="description">{t.form.description}</Label>
                <textarea
                  id="description"
                  rows={3}
                  className={textareaClass}
                  {...form.register('description')}
                />
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={Layers3Icon}
            title={t.form.variants}
            description={t.form.variantsHint}
          >
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="sizes"
                  label={t.form.sizes}
                  hint={t.form.sizesHint}
                  value={sizesText}
                  onChange={(event) => {
                    setSizesText(event.target.value);
                    rebuild(event.target.value, colorsText);
                  }}
                />
                <FormField
                  id="colors"
                  label={t.form.colors}
                  hint={t.form.colorsHint}
                  value={colorsText}
                  onChange={(event) => {
                    setColorsText(event.target.value);
                    rebuild(sizesText, event.target.value);
                  }}
                />
              </div>
              {variants.fields.length ? (
                <VariantGrid
                  rows={variants.fields}
                  register={form.register as never}
                  errors={errors as never}
                  showOpening={canSetOpening}
                  basePrice={basePrice ? String(basePrice) : undefined}
                  onRemove={(index) => {
                    removed.add(pairKey(form.getValues(`variants.${index}`)));
                    variants.remove(index);
                  }}
                />
              ) : (
                <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                  {t.form.noVariants}
                </p>
              )}
              {listError ? (
                <p className="text-sm text-destructive">
                  {productCodeMessage(locale, listError)}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t.form.ownPriceNote}
                </p>
              )}
            </div>
          </SectionCard>

          <SectionCard
            icon={ImagesIcon}
            title={t.form.photos}
            description={t.form.photosHint}
          >
            <div className="grid gap-3">
              <PhotoPicker
                photos={photos}
                onChange={setPhotos}
                colors={colors}
                disabled={busy}
              />
              {photoError && !photosValid() ? (
                <p className="text-sm text-destructive" role="alert">
                  {t.form.fixPhotos}
                </p>
              ) : null}
            </div>
          </SectionCard>
        </div>

        <aside className="grid gap-6 lg:sticky lg:top-6">
          <SectionCard icon={ListChecksIcon} title={t.form.summary}>
            <div className="grid gap-4">
              <CategorySelect
                mode="field"
                value={categoryId ?? ''}
                onChange={(id) => setCategoryId(id || null)}
              />
              <dl className="grid gap-2.5 text-sm">
                <SummaryRow
                  label={t.form.summaryVariants}
                  value={formatNumber(variants.fields.length, locale)}
                />
                <SummaryRow
                  label={t.form.summaryPhotos}
                  value={formatNumber(photos.length, locale)}
                />
                {canSetOpening ? (
                  <SummaryRow
                    label={t.form.summaryStock}
                    value={formatNumber(openingTotal, locale)}
                  />
                ) : null}
                {missingColors ? (
                  <SummaryRow
                    label={t.form.summaryMissing}
                    value={formatNumber(missingColors, locale)}
                    warn
                  />
                ) : null}
              </dl>
            </div>
          </SectionCard>
        </aside>
      </div>

      {generalError ? (
        <Alert variant="destructive">
          <AlertDescription>{generalError}</AlertDescription>
        </Alert>
      ) : null}
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-2 border-t bg-background/90 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => navigate('/products')}
        >
          {t.common.cancel}
        </Button>
        <Button
          type="submit"
          disabled={busy}
          aria-live="polite"
          className="min-w-36"
        >
          {busy ? (
            <Loader2Icon className="animate-spin" aria-hidden />
          ) : (
            <CheckIcon aria-hidden />
          )}
          {uploading
            ? t.form.uploadingPhotos(uploading.done, uploading.total)
            : create.isPending
              ? t.common.saving
              : t.form.create}
        </Button>
      </div>
    </form>
  );
}

function SummaryRow({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={
          warn
            ? 'font-semibold text-amber-600 dark:text-amber-400'
            : 'font-semibold tabular-nums'
        }
      >
        {value}
      </dd>
    </div>
  );
}
