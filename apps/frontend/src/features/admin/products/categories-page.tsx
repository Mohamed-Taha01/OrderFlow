import { zodResolver } from '@hookform/resolvers/zod';
import {
  type CategoryCreate,
  type CategoryInput,
  categoryInputSchema,
  type CategorySummary,
} from '@orderflow/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  FolderTreeIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { PageError, PageLoading } from '@/components/page-state';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorCode, errorFields } from '@/lib/error-messages';
import { cn } from '@/lib/utils';
import { type Locale, useUiStore } from '@/stores/ui-store';
import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
  useReorderCategories,
  useUpdateCategory,
} from './api';
import { PageHeader } from '@/components/page-header';
import { SectionCard } from './components/section-card';
import { productCodeMessage, productMessages } from './messages';

function failure(locale: Locale, error: unknown): string | null {
  if (!error) return null;
  return productCodeMessage(
    locale,
    Object.values(errorFields(error))[0] ?? errorCode(error),
  );
}

/**
 * US5: flat categories, in the order the store shows them. A hidden
 * category keeps its products as they are; one with products cannot be
 * deleted (FR-001 to FR-003).
 */
export function CategoriesPage({ canManage }: { canManage: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const categories = useCategories();
  const update = useUpdateCategory();
  const reorder = useReorderCategories();
  const remove = useDeleteCategory();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );

  const error = failure(
    locale,
    [update, reorder, remove].find((m) => m.isError)?.error,
  );

  function move(list: CategorySummary[], index: number, step: -1 | 1) {
    const ids = list.map((category) => category.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    reorder.mutate(ids);
  }

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        title={t.categories.title}
        description={t.categories.subtitle}
      />

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div
        className={cn(
          'grid items-start gap-6',
          canManage && 'lg:grid-cols-[minmax(0,1fr)_18rem]',
        )}
      >
        <SectionCard
          icon={FolderTreeIcon}
          title={t.categories.list}
          contentClassName="p-0"
        >
          {categories.isPending ? (
            <PageLoading />
          ) : categories.isError ? (
            <PageError onRetry={() => void categories.refetch()} />
          ) : categories.data.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {t.categories.empty}
            </p>
          ) : (
            <ul className="divide-y">
              {categories.data.map((category, index, list) => (
                <li
                  key={category.id}
                  className="flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/30"
                >
                  <span
                    className="w-6 text-center text-xs font-medium text-muted-foreground tabular-nums"
                    aria-hidden
                  >
                    {index + 1}
                  </span>
                  {renaming?.id === category.id ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        update.mutate(
                          { id: category.id, name: renaming.name },
                          { onSuccess: () => setRenaming(null) },
                        );
                      }}
                    >
                      <Input
                        aria-label={t.categories.name}
                        value={renaming.name}
                        onChange={(event) =>
                          setRenaming({
                            id: category.id,
                            name: event.target.value,
                          })
                        }
                        autoFocus
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={update.isPending}
                      >
                        {t.common.save}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setRenaming(null)}
                      >
                        {t.common.cancel}
                      </Button>
                    </form>
                  ) : (
                    <div className="grid flex-1 gap-0.5">
                      <span className="font-medium" dir="auto">
                        {category.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t.categories.products(category.productCount)}
                      </span>
                    </div>
                  )}
                  {category.status === 'Hidden' ? (
                    <Badge variant="outline">{t.common.hidden}</Badge>
                  ) : null}
                  {canManage && renaming?.id !== category.id ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${t.common.moveUp} ${category.name}`}
                        disabled={index === 0 || reorder.isPending}
                        onClick={() => move(list, index, -1)}
                      >
                        <ArrowUpIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${t.common.moveDown} ${category.name}`}
                        disabled={
                          index === list.length - 1 || reorder.isPending
                        }
                        onClick={() => move(list, index, 1)}
                      >
                        <ArrowDownIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${t.common.edit} ${category.name}`}
                        onClick={() =>
                          setRenaming({ id: category.id, name: category.name })
                        }
                      >
                        <PencilIcon aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={update.isPending}
                        onClick={() =>
                          update.mutate({
                            id: category.id,
                            status:
                              category.status === 'Hidden'
                                ? 'Active'
                                : 'Hidden',
                          })
                        }
                      >
                        {category.status === 'Hidden'
                          ? t.categories.show
                          : t.categories.hide}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`${t.common.delete} ${category.name}`}
                        disabled={remove.isPending}
                        onClick={() => {
                          if (window.confirm(t.common.confirmDelete))
                            remove.mutate(category.id);
                        }}
                      >
                        <Trash2Icon aria-hidden />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
        {canManage ? (
          <aside className="lg:sticky lg:top-6">
            <SectionCard icon={PlusIcon} title={t.categories.newTitle}>
              <NewCategory locale={locale} />
            </SectionCard>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function NewCategory({ locale }: { locale: Locale }) {
  const t = productMessages(locale);
  const create = useCreateCategory();
  const form = useForm<CategoryInput, unknown, CategoryCreate>({
    resolver: zodResolver(categoryInputSchema),
    defaultValues: { name: '' },
  });
  const fieldError = form.formState.errors.name?.message;

  return (
    <form
      className="grid gap-3"
      noValidate
      onSubmit={form.handleSubmit((input) =>
        create.mutate(input, {
          onSuccess: () => form.reset({ name: '' }),
          onError: (error) => {
            const code = errorFields(error).name;
            if (code) form.setError('name', { message: code });
          },
        }),
      )}
    >
      <div>
        <FormField
          id="category-name"
          label={t.categories.name}
          error={
            fieldError ? productCodeMessage(locale, fieldError) : undefined
          }
          {...form.register('name')}
        />
      </div>
      <Button type="submit" disabled={create.isPending}>
        {create.isPending ? t.common.saving : t.categories.create}
      </Button>
    </form>
  );
}
