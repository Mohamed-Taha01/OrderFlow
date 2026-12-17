import { Trash2Icon } from 'lucide-react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUiStore } from '@/stores/ui-store';
import { productCodeMessage, productMessages } from '../messages';
import { rowLabel } from '../variant-options';

/** The fields a grid row edits, as the create and add-variants forms hold them. */
export interface VariantRow {
  sku: string;
  size: string | null;
  color: string | null;
  priceOverride?: string | null;
  openingQuantity?: number;
}

type GridForm = { variants: VariantRow[] };

/** On phones each row is a small card: a cell shows its column name above it. */
const cell =
  'px-3 py-2.5 align-top max-sm:p-0 max-sm:before:mb-1 max-sm:before:block max-sm:before:text-xs max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)]';
const head =
  'px-3 py-2.5 text-start text-xs font-medium tracking-wide text-muted-foreground';

/**
 * One editable row per size and color pair: SKU, own price, and (for a member
 * who can receive stock) the opening quantity. Size and color are shown, not
 * edited: they come from the lists above the grid.
 */
export function VariantGrid({
  rows,
  register,
  errors,
  onRemove,
  showOpening,
  basePrice,
}: {
  rows: readonly (VariantRow & { id: string })[];
  register: UseFormRegister<GridForm>;
  errors: FieldErrors<GridForm>;
  onRemove: (index: number) => void;
  showOpening: boolean;
  /** Shown as the own price's placeholder: what the variant sells for when it is left empty. */
  basePrice?: string;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const rowErrors = errors.variants;

  const message = (
    index: number,
    field: 'sku' | 'priceOverride' | 'openingQuantity' | 'size',
  ) => {
    const code = rowErrors?.[index]?.[field]?.message;
    return code ? productCodeMessage(locale, code) : undefined;
  };

  return (
    <div className="relative overflow-x-auto rounded-lg border max-sm:border-0">
      <table className="w-full text-sm max-sm:block">
        <thead className="bg-muted/60 max-sm:sr-only">
          <tr>
            <th className={head}>{t.form.size}</th>
            <th className={head}>{t.form.color}</th>
            <th className={head}>{t.form.sku}</th>
            <th className={head}>{t.form.ownPrice}</th>
            {showOpening ? <th className={head}>{t.form.opening}</th> : null}
            <th className="w-12 px-3 py-2.5">
              <span className="sr-only">{t.common.remove}</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-sm:grid max-sm:gap-3">
          {rows.map((row, index) => {
            const label = rowLabel(row);
            const suffix = label ? ` ${label}` : '';
            return (
              <tr
                key={row.id}
                className="border-t transition-colors hover:bg-muted/30 max-sm:relative max-sm:grid max-sm:grid-cols-2 max-sm:gap-3 max-sm:rounded-lg max-sm:border max-sm:p-3"
              >
                <td className={cell} data-label={t.form.size}>
                  <OptionChip value={row.size} />
                  <FieldError text={message(index, 'size')} />
                </td>
                <td className={cell} data-label={t.form.color}>
                  <OptionChip value={row.color} />
                </td>
                <td
                  className={`${cell} max-sm:col-span-2`}
                  data-label={t.form.sku}
                >
                  <Input
                    dir="ltr"
                    className="h-8 min-w-36 font-mono text-[0.8125rem] uppercase"
                    aria-label={`${t.form.sku}${suffix}`}
                    aria-invalid={message(index, 'sku') ? true : undefined}
                    {...register(`variants.${index}.sku`)}
                  />
                  <FieldError text={message(index, 'sku')} />
                </td>
                <td className={cell} data-label={t.form.ownPrice}>
                  <div className="relative" dir="ltr">
                    <Input
                      dir="ltr"
                      inputMode="decimal"
                      className="h-8 min-w-28 pe-11"
                      placeholder={basePrice || '—'}
                      aria-label={`${t.form.ownPrice}${suffix}`}
                      aria-invalid={
                        message(index, 'priceOverride') ? true : undefined
                      }
                      {...register(`variants.${index}.priceOverride`, {
                        setValueAs: (value: string | null) =>
                          value ? value : null,
                      })}
                    />
                    <span
                      className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs text-muted-foreground"
                      aria-hidden
                    >
                      {t.common.egp}
                    </span>
                  </div>
                  <FieldError text={message(index, 'priceOverride')} />
                </td>
                {showOpening ? (
                  <td className={cell} data-label={t.form.opening}>
                    <Input
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="0"
                      className="h-8 min-w-20"
                      aria-label={`${t.form.opening}${suffix}`}
                      aria-invalid={
                        message(index, 'openingQuantity') ? true : undefined
                      }
                      {...register(`variants.${index}.openingQuantity`, {
                        setValueAs: (value: string | number | undefined) =>
                          value === '' || value === undefined
                            ? undefined
                            : Number(value),
                      })}
                    />
                    <FieldError text={message(index, 'openingQuantity')} />
                  </td>
                ) : null}
                <td className="px-2 py-2.5 text-end align-top max-sm:absolute max-sm:end-1 max-sm:top-1 max-sm:p-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label={t.common.remove}
                    onClick={() => onRemove(index)}
                  >
                    <Trash2Icon aria-hidden />
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A size or color as a small chip, or a dash when the variant has none. */
function OptionChip({ value }: { value: string | null }) {
  if (!value)
    return (
      <span className="inline-flex h-8 items-center text-muted-foreground">
        —
      </span>
    );
  return (
    <span className="inline-flex h-8 items-center">
      <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
        {value}
      </span>
    </span>
  );
}

function FieldError({ text }: { text?: string }) {
  return text ? <p className="mt-1 text-xs text-destructive">{text}</p> : null;
}
