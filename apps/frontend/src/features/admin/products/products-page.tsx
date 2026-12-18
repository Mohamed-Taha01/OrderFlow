import { PRODUCT_STATUSES } from '@orderflow/shared';
import { PackageIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { PageError, PageLoading } from '@/components/page-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatMoney, formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useProducts } from './api';
import { CategorySelect } from './components/category-select';
import { selectClass } from '@/components/field-styles';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { productMessages } from './messages';

/**
 * US1: the store's products, 20 to a page, searchable by name or SKU and
 * filtered by status and (US5) category (FR-009).
 */
export function ProductsPage({ canManage }: { canManage: boolean }) {
  const locale = useUiStore((state) => state.locale);
  const t = productMessages(locale);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const search = useDeferredValue(q.trim());
  const products = useProducts({ q: search, status, categoryId, page });
  const filtered = Boolean(search || status || categoryId);

  const statusLabel = (value: string) =>
    value === 'Archived' ? t.common.archived : t.common.published;
  const price = (min: string, max: string) =>
    min === max
      ? formatMoney(min, locale)
      : `${formatMoney(min, locale)} – ${formatMoney(max, locale)}`;

  return (
    <div className="grid gap-6 *:min-w-0">
      <PageHeader
        title={t.list.title}
        description={t.list.subtitle}
        actions={
          canManage ? (
            <Button asChild>
              <Link to="/products/new">
                <PlusIcon aria-hidden />
                {t.list.newProduct}
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <SearchIcon
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            aria-label={t.list.search}
            placeholder={t.list.search}
            className="ps-9"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          aria-label={t.list.status}
          className={selectClass}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t.list.allStatuses}</option>
          {PRODUCT_STATUSES.map((value) => (
            <option key={value} value={value}>
              {statusLabel(value)}
            </option>
          ))}
        </select>
        <CategorySelect
          mode="filter"
          value={categoryId}
          onChange={(id) => {
            setCategoryId(id);
            setPage(1);
          }}
        />
      </div>

      {products.isPending ? (
        <PageLoading />
      ) : products.isError ? (
        <PageError onRetry={() => void products.refetch()} />
      ) : products.data.items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span
              className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
              aria-hidden
            >
              <PackageIcon className="size-6" />
            </span>
            <p className="text-sm text-muted-foreground">
              {filtered ? t.list.noMatch : t.list.empty}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.name}
                  </th>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.category}
                  </th>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.price}
                  </th>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.variants}
                  </th>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.available}
                  </th>
                  <th className="px-4 py-2.5 text-start font-medium">
                    {t.list.status}
                  </th>
                </tr>
              </thead>
              <tbody>
                {products.data.items.map((product) => (
                  <tr
                    key={product.id}
                    className="border-t transition-colors hover:bg-muted/30"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={`/products/${product.id}`}
                        className="flex items-center gap-3 font-medium hover:underline"
                      >
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt=""
                            className="size-10 rounded-md object-cover ring-1 ring-foreground/10"
                          />
                        ) : (
                          <span
                            className="flex size-10 items-center justify-center rounded-md bg-muted"
                            aria-hidden
                          >
                            <PackageIcon className="size-4 text-muted-foreground" />
                          </span>
                        )}
                        {product.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {product.categoryName ?? t.common.none}
                    </td>
                    <td className="px-4 py-3">
                      {price(product.minPrice, product.maxPrice)}
                    </td>
                    <td className="px-4 py-3">
                      {formatNumber(product.variantCount, locale)}
                    </td>
                    <td className="px-4 py-3">
                      {formatNumber(product.available, locale)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          product.status === 'Archived'
                            ? 'outline'
                            : 'secondary'
                        }
                      >
                        {statusLabel(product.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={products.data.page}
            pages={Math.max(
              1,
              Math.ceil(products.data.total / products.data.pageSize),
            )}
            onPage={setPage}
            labels={t.common}
          />
        </>
      )}
    </div>
  );
}
