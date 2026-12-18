import {
  IMAGE_RULES,
  type ProductDetail,
  type ProductImageSummary,
} from '@orderflow/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ImageOffIcon,
  ImagesIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { errorCode, errorFields } from '@/lib/error-messages';
import { useUiStore } from '@/stores/ui-store';
import {
  useDeleteImage,
  useReorderImages,
  useUpdateImageColor,
  useUploadImage,
} from '../api';
import { productCodeMessage, productMessages } from '../messages';
import { selectClass } from '@/components/field-styles';
import { SectionCard } from './section-card';

/** The value of the "general photo" choice in a color select. */
const GENERAL = '';

/**
 * US4: photos per color (FR-015 to FR-019). Each color without a photo is
 * flagged; publishing never waits for one. The type and size check here is a
 * hint: the server checks the bytes.
 */
export function PhotoManager({
  product,
  canManage,
}: {
  product: ProductDetail;
  canManage: boolean;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const upload = useUploadImage(product.id);
  const recolor = useUpdateImageColor();
  const reorder = useReorderImages(product.id);
  const remove = useDeleteImage();
  const fileInput = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState(GENERAL);
  const [hint, setHint] = useState<string | null>(null);

  const failed = [upload, recolor, reorder, remove].find(
    (mutation) => mutation.isError,
  )?.error;
  const failure = failed
    ? productCodeMessage(
        locale,
        Object.values(errorFields(failed))[0] ?? errorCode(failed),
      )
    : null;

  const groups: {
    color: string | null;
    label: string;
    images: ProductImageSummary[];
  }[] = [
    ...product.colors.map(({ color: name }) => ({
      color: name,
      label: name,
      images: product.images.filter(
        (image) => image.color?.toLowerCase() === name.toLowerCase(),
      ),
    })),
    {
      color: null,
      label: t.photos.general,
      images: product.images.filter((image) => image.color === null),
    },
  ];

  /** Swaps a photo with the previous or next one of its own group, keeping the rest in place. */
  function move(group: ProductImageSummary[], index: number, step: -1 | 1) {
    const other = group[index + step];
    if (!other) return;
    const ids = product.images.map((image) => image.id);
    const a = ids.indexOf(group[index].id);
    const b = ids.indexOf(other.id);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    reorder.mutate(ids);
  }

  function send(file: File | undefined) {
    if (!file) return;
    if (!(IMAGE_RULES.contentTypes as readonly string[]).includes(file.type)) {
      setHint(t.photos.wrongType);
      return;
    }
    if (file.size > IMAGE_RULES.maxBytes) {
      setHint(t.photos.tooLarge);
      return;
    }
    setHint(null);
    upload.mutate(
      { file, color: color || null },
      {
        onSettled: () => {
          if (fileInput.current) fileInput.current.value = '';
        },
      },
    );
  }

  const colorSelect = (
    value: string,
    onChange: (value: string) => void,
    label: string,
    id: string,
  ) => (
    <select
      id={id}
      aria-label={label}
      className={selectClass}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value={GENERAL}>{t.photos.general}</option>
      {product.colors.map(({ color: name }) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );

  return (
    <SectionCard
      icon={ImagesIcon}
      title={t.photos.title}
      description={t.photos.hint}
      contentClassName="grid gap-5"
    >
      {canManage ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="photo-color">{t.photos.color}</Label>
            {colorSelect(color, setColor, t.photos.color, 'photo-color')}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept={IMAGE_RULES.contentTypes.join(',')}
            className="sr-only"
            aria-label={t.photos.upload}
            onChange={(event) => send(event.target.files?.[0])}
          />
          <Button
            type="button"
            disabled={upload.isPending}
            onClick={() => fileInput.current?.click()}
          >
            <UploadIcon aria-hidden />
            {upload.isPending ? t.photos.uploading : t.photos.upload}
          </Button>
        </div>
      ) : null}
      {hint ? <p className="text-sm text-destructive">{hint}</p> : null}
      {failure ? (
        <Alert variant="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      ) : null}

      {groups.map((group) =>
        group.color === null && group.images.length === 0 ? null : (
          <section
            key={group.color ?? 'general'}
            className="grid gap-2"
            aria-label={group.label}
          >
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-medium" dir="auto">
                {group.label}
              </h3>
              {group.color !== null && group.images.length === 0 ? (
                <Badge
                  variant="outline"
                  className="text-amber-700 dark:text-amber-400"
                >
                  <ImageOffIcon aria-hidden />
                  {t.photos.missing(group.color)}
                </Badge>
              ) : null}
            </div>
            {group.images.length ? (
              <ul className="flex flex-wrap gap-3">
                {group.images.map((image, index) => (
                  <li
                    key={image.id}
                    className="grid w-36 gap-2 rounded-lg border p-2"
                  >
                    <img
                      src={image.url}
                      alt={group.label}
                      className="aspect-square w-full rounded-md object-cover"
                    />
                    {canManage ? (
                      <>
                        {colorSelect(
                          image.color ?? GENERAL,
                          (value) =>
                            recolor.mutate({
                              imageId: image.id,
                              color: value || null,
                            }),
                          `${t.photos.color} ${index + 1}`,
                          `photo-color-${image.id}`,
                        )}
                        <div className="flex justify-between">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t.common.moveUp}
                            disabled={index === 0 || reorder.isPending}
                            onClick={() => move(group.images, index, -1)}
                          >
                            <ArrowUpIcon aria-hidden />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t.common.moveDown}
                            disabled={
                              index === group.images.length - 1 ||
                              reorder.isPending
                            }
                            onClick={() => move(group.images, index, 1)}
                          >
                            <ArrowDownIcon aria-hidden />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t.common.delete}
                            disabled={remove.isPending}
                            onClick={() => remove.mutate(image.id)}
                          >
                            <Trash2Icon aria-hidden />
                          </Button>
                        </div>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ),
      )}
      {product.images.length === 0 && product.colors.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.photos.empty}</p>
      ) : null}
    </SectionCard>
  );
}
