import { IMAGE_RULES } from '@orderflow/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ImagePlusIcon,
  ImageOffIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import { productMessages } from '../messages';
import { matchColor, rejectPhoto, type StagedPhoto } from '../staged-photos';
import { selectClass } from '@/components/field-styles';

const GENERAL = '';

/**
 * Photos picked before the product exists: a preview, a color from the
 * product's colors (or general), and their order. Nothing is uploaded here;
 * the form uploads them after it creates the product.
 */
export function PhotoPicker({
  photos,
  onChange,
  colors,
  disabled,
}: {
  photos: StagedPhoto[];
  onChange: (photos: StagedPhoto[]) => void;
  colors: string[];
  disabled?: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [notes, setNotes] = useState<string[]>([]);

  // Previews are object URLs: free them when the form goes away.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  useEffect(
    () => () =>
      latest.current.forEach((photo) => URL.revokeObjectURL(photo.preview)),
    [],
  );

  function add(files: FileList | null) {
    if (!files?.length) return;
    const next = [...photos];
    const skipped: string[] = [];
    for (const file of Array.from(files)) {
      const why = rejectPhoto(file);
      if (why) {
        skipped.push(t.form.skipped(file.name, t.photos[why]));
        continue;
      }
      if (next.length >= IMAGE_RULES.maxPerProduct) {
        skipped.push(t.form.tooManyPhotos);
        break;
      }
      // A new photo takes the first color that has none yet, else it is general.
      const pictured = new Set(
        next.flatMap((photo) =>
          photo.color ? [photo.color.toLowerCase()] : [],
        ),
      );
      const color =
        colors.find((name) => !pictured.has(name.toLowerCase())) ?? null;
      next.push({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        color,
      });
    }
    setNotes(skipped);
    onChange(next);
    if (input.current) input.current.value = '';
  }

  function remove(index: number) {
    URL.revokeObjectURL(photos[index].preview);
    onChange(photos.filter((_, i) => i !== index));
  }

  function move(index: number, step: -1 | 1) {
    const next = [...photos];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  }

  const pictured = new Set(
    photos.flatMap((photo) => {
      const color = matchColor(colors, photo.color);
      return color ? [color] : [];
    }),
  );
  const missing = colors.filter((color) => !pictured.has(color));

  const full = photos.length >= IMAGE_RULES.maxPerProduct;
  const [dragging, setDragging] = useState(false);

  return (
    <div className="grid gap-4">
      <div
        className={cn(
          'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors',
          dragging
            ? 'border-primary bg-primary/5'
            : 'border-border bg-muted/30',
          (disabled || full) && 'opacity-60',
        )}
        onDragOver={(event) => {
          if (disabled || full) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!disabled && !full) add(event.dataTransfer.files);
        }}
      >
        <span
          className="flex size-10 items-center justify-center rounded-full bg-background text-muted-foreground shadow-xs ring-1 ring-border"
          aria-hidden
        >
          <ImagePlusIcon className="size-5" />
        </span>
        <p className="text-sm font-medium">{t.form.dropPhotos}</p>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>{t.form.orPick}</span>
          <input
            ref={input}
            id={inputId}
            type="file"
            multiple
            accept={IMAGE_RULES.contentTypes.join(',')}
            className="sr-only"
            aria-label={t.form.addPhotos}
            disabled={disabled || full}
            onChange={(event) => add(event.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || full}
            onClick={() => input.current?.click()}
          >
            {t.form.addPhotos}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t.photos.hint} ·{' '}
          <span dir="ltr">
            {photos.length} / {IMAGE_RULES.maxPerProduct}
          </span>
        </p>
      </div>

      {notes.length ? (
        <ul className="grid gap-1 text-sm text-destructive" role="status">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}

      {photos.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((photo, index) => {
            const colorGone = matchColor(colors, photo.color) === undefined;
            const label = t.form.photoAt(index + 1);
            return (
              <li
                key={photo.id}
                className={cn(
                  'grid gap-2 rounded-lg border bg-card p-1.5 shadow-xs',
                  colorGone && 'border-destructive/60',
                )}
                aria-label={label}
              >
                <div className="relative">
                  <img
                    src={photo.preview}
                    alt={label}
                    className="aspect-square w-full rounded-md object-cover"
                  />
                  <span
                    className="absolute start-1.5 top-1.5 rounded bg-background/90 px-1.5 text-xs font-medium tabular-nums shadow-xs"
                    aria-hidden
                  >
                    {index + 1}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute end-1.5 top-1.5 size-7 rounded-full bg-background/90 shadow-xs hover:bg-destructive hover:text-white"
                    aria-label={`${t.common.remove} ${index + 1}`}
                    disabled={disabled}
                    onClick={() => remove(index)}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </div>
                <select
                  aria-label={`${t.photos.color} ${index + 1}`}
                  aria-invalid={colorGone ? true : undefined}
                  className={cn(selectClass, 'h-8 w-full px-2 text-xs')}
                  disabled={disabled}
                  value={
                    colorGone
                      ? (photo.color ?? GENERAL)
                      : (matchColor(colors, photo.color) ?? GENERAL)
                  }
                  onChange={(event) =>
                    onChange(
                      photos.map((p) =>
                        p.id === photo.id
                          ? { ...p, color: event.target.value || null }
                          : p,
                      ),
                    )
                  }
                >
                  {colorGone ? (
                    <option value={photo.color ?? GENERAL}>
                      {photo.color}
                    </option>
                  ) : null}
                  <option value={GENERAL}>{t.photos.general}</option>
                  {colors.map((color) => (
                    <option key={color} value={color}>
                      {color}
                    </option>
                  ))}
                </select>
                {colorGone ? (
                  <p className="px-0.5 text-xs text-destructive">
                    {t.form.photoColorGone}
                  </p>
                ) : null}
                <div className="flex justify-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`${t.common.moveUp} ${index + 1}`}
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUpIcon
                      className="ltr:-rotate-90 rtl:rotate-90"
                      aria-hidden
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`${t.common.moveDown} ${index + 1}`}
                    disabled={disabled || index === photos.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDownIcon
                      className="ltr:-rotate-90 rtl:rotate-90"
                      aria-hidden
                    />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {missing.length ? (
        <div className="flex flex-wrap gap-2">
          {missing.map((color) => (
            <Badge
              key={color}
              variant="outline"
              className="text-amber-700 dark:text-amber-400"
            >
              <ImageOffIcon aria-hidden />
              {t.photos.missing(color)}
            </Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}
