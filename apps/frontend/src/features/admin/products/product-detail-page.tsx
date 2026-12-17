import {
  ArchiveIcon,
  BanknoteIcon,
  BoxesIcon,
  ImageOffIcon,
  ImagesIcon,
  Layers3Icon,
  type LucideIcon,
  PencilIcon,
  WarehouseIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatMoney, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui-store';
import { useProduct } from './api';
import { AddVariantsCard } from './components/add-variants-card';
import { PageHeader } from './components/page-header';
import { PhotoManager } from './components/photo-manager';
import { ProductEditCard } from './components/product-edit-card';
import { SectionCard } from './components/section-card';
import { StockPanel } from './components/stock-panel';
import { VariantEditor } from './components/variant-editor';
import { productMessages } from './messages';
import type { CreatedProductState } from './product-form-page';

export interface ProductPermissions {
  canManage: boolean;
  canReceive: boolean;
  canAdjust: boolean;
}

/**
 * One product: its variants with their stock panel (US1, US2, US7), photos
 * (US4), and editing (US6), each shown to a member who may use it.
 */
export function ProductDetailPage({
  permissions,
}: {
  permissions: ProductPermissions;
}) {
  const { id = '' } = useParams();
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const product = useProduct(id);
  const photoFailures =
    (useLocation().state as CreatedProductState | null)?.photoFailures ?? [];
  /** The variant whose stock panel or editor is open under the table. */
  const [open, setOpen] = useState<{
    id: string;
    mode: 'stock' | 'edit';
  } | null>(null);
  const toggle = (id: string, mode: 'stock' | 'edit') =>
    setOpen(open?.id === id && open.mode === mode ? null : { id, mode });

  if (product.isPending) return <PageLoading />;
  if (product.isError)
    return <PageError onRetry={() => void product.refetch()} />;
  const data = product.data;
  const selected = data.variants.find((variant) => variant.id === open?.id);

  const isOpen = (variantId: string, mode: 'stock' | 'edit') =>
    open?.id === variantId && open.mode === mode;
  const missingPhotos = data.colors.filter((color) => !color.hasImage).length;
  const head =
    'px-3 py-2.5 text-start text-xs font-medium tracking-wide text-muted-foreground';
  const cell = 'px-3 py-3';

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        back={{ to: '/products', label: t.detail.back }}
        title={data.name}
        meta={
          <Badge variant={data.status === 'Archived' ? 'outline' : 'secondary'}>
            {data.status === 'Archived'
              ? t.common.archived
              : t.common.published}
          </Badge>
        }
        description={
          data.description ? (
            <span className="whitespace-pre-line">{data.description}</span>
          ) : undefined
        }
      />
      {data.status === 'Archived' ? (
        <Alert>
          <ArchiveIcon aria-hidden />
          <AlertDescription>{t.detail.archived}</AlertDescription>
        </Alert>
      ) : null}
      {photoFailures.length ? (
        <Alert variant="destructive">
          <AlertDescription>
            {t.detail.photosFailed(
              photoFailures.join(locale === 'ar' ? '، ' : ', '),
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          icon={BanknoteIcon}
          label={t.detail.basePrice}
          value={formatMoney(data.basePrice, locale)}
        />
        <Stat
          icon={Layers3Icon}
          label={t.detail.variantCount}
          value={formatNumber(data.variants.length, locale)}
        />
        <Stat
          icon={ImagesIcon}
          label={t.detail.photoCount}
          value={formatNumber(data.images.length, locale)}
        />
        <Stat
          icon={ImageOffIcon}
          label={t.detail.missingPhotos}
          value={formatNumber(missingPhotos, locale)}
          warn={missingPhotos > 0}
        />
      </dl>

      <SectionCard
        icon={BoxesIcon}
        title={t.detail.variants}
        contentClassName="p-0"
      >
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className={head}>{t.form.sku}</th>
                <th className={head}>{t.form.size}</th>
                <th className={head}>{t.form.color}</th>
                <th className={head}>{t.list.price}</th>
                <th className={head}>{t.detail.physical}</th>
                <th className={head}>{t.detail.reserved}</th>
                <th className={head}>{t.detail.available}</th>
                <th className={head}>{t.list.status}</th>
                <th className="px-3 py-2.5">
                  <span className="sr-only">{t.detail.stock}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.variants.map((variant) => (
                <tr
                  key={variant.id}
                  className={cn(
                    'border-t transition-colors',
                    open?.id === variant.id
                      ? 'bg-primary/5'
                      : 'hover:bg-muted/30',
                  )}
                >
                  <td className={cn(cell, 'whitespace-nowrap')}>
                    <bdi dir="ltr" className="font-mono text-[0.8125rem]">
                      {variant.sku}
                    </bdi>
                  </td>
                  <td className={cell}>{variant.size ?? '—'}</td>
                  <td className={cell}>{variant.color ?? '—'}</td>
                  <td className={cn(cell, 'whitespace-nowrap')}>
                    {formatMoney(variant.price, locale)}
                  </td>
                  <td className={cn(cell, 'tabular-nums')}>
                    {formatNumber(variant.physical, locale)}
                  </td>
                  <td
                    className={cn(cell, 'tabular-nums text-muted-foreground')}
                  >
                    {formatNumber(variant.reserved, locale)}
                  </td>
                  <td
                    className={cn(
                      cell,
                      'font-semibold tabular-nums',
                      variant.available === 0 && 'text-muted-foreground',
                    )}
                  >
                    {formatNumber(variant.available, locale)}
                  </td>
                  <td className={cell}>
                    <Badge variant={variant.forSale ? 'secondary' : 'outline'}>
                      {variant.forSale ? t.detail.forSale : t.detail.notForSale}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-end whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      <Button
                        type="button"
                        variant={
                          isOpen(variant.id, 'stock') ? 'secondary' : 'ghost'
                        }
                        size="sm"
                        aria-expanded={isOpen(variant.id, 'stock')}
                        aria-label={`${t.detail.stock} ${variant.sku}`}
                        onClick={() => toggle(variant.id, 'stock')}
                      >
                        <WarehouseIcon aria-hidden />
                        <span className="max-md:sr-only">{t.detail.stock}</span>
                      </Button>
                      {permissions.canManage ? (
                        <Button
                          type="button"
                          variant={
                            isOpen(variant.id, 'edit') ? 'secondary' : 'ghost'
                          }
                          size="sm"
                          aria-expanded={isOpen(variant.id, 'edit')}
                          aria-label={`${t.common.edit} ${variant.sku}`}
                          onClick={() => toggle(variant.id, 'edit')}
                        >
                          <PencilIcon aria-hidden />
                          <span className="max-md:sr-only">
                            {t.common.edit}
                          </span>
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {selected && open ? (
          <div className="border-t bg-muted/30 p-5">
            {open.mode === 'stock' ? (
              <StockPanel
                key={selected.id}
                variantId={selected.id}
                canOpen={
                  permissions.canReceive &&
                  !selected.hasOpening &&
                  !selected.hasHistory
                }
                canAdjust={permissions.canAdjust}
              />
            ) : (
              <VariantEditor
                key={selected.id}
                variant={selected}
                onDone={() => setOpen(null)}
              />
            )}
          </div>
        ) : null}
      </SectionCard>

      <div
        className={cn(
          'grid items-start gap-6',
          permissions.canManage && 'lg:grid-cols-[minmax(0,1fr)_20rem]',
        )}
      >
        <div className="grid min-w-0 gap-6">
          <PhotoManager product={data} canManage={permissions.canManage} />
          {permissions.canManage && data.status !== 'Archived' ? (
            <AddVariantsCard
              product={data}
              showOpening={permissions.canReceive}
            />
          ) : null}
        </div>
        {permissions.canManage ? (
          <aside className="lg:sticky lg:top-6">
            <ProductEditCard key={data.id} product={data} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

/** One figure in the strip under the title. */
function Stat({
  icon: Icon,
  label,
  value,
  warn,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-lg',
          warn
            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
            : 'bg-muted text-muted-foreground',
        )}
        aria-hidden
      >
        <Icon className="size-4.5" />
      </span>
      <div className="grid min-w-0 gap-0.5">
        <dt className="truncate text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-base font-semibold tabular-nums">
          {value}
        </dd>
      </div>
    </div>
  );
}
