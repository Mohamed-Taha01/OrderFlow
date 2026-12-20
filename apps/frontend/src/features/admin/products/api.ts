import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AddVariantsInput,
  AdjustmentInput,
  CategoryInput,
  CategorySummary,
  CategoryUpdateInput,
  CreateProductInput,
  GoodsReceiptInput,
  OpeningBalanceInput,
  LowStockRow,
  Page,
  ProductDetail,
  ProductImageSummary,
  ProductRow,
  UpdateProductInput,
  UpdateVariantInput,
  VariantDetail,
  VariantPick,
  VariantStock,
} from '@orderflow/shared';
import { api } from '@/lib/api';

/**
 * Query keys of the catalog and stock screens. Each story adds its hooks
 * below (specs/003-product-catalog/tasks.md).
 */
export const productKeys = {
  all: ['products'] as const,
  list: (filters: {
    q?: string;
    categoryId?: string;
    status?: string;
    page?: number;
  }) => ['products', 'list', filters] as const,
  detail: (id: string) => ['products', 'detail', id] as const,
  categories: ['categories'] as const,
  variantSearch: (q: string) => ['variants', 'search', q] as const,
  variantStock: (id: string, page: number) =>
    ['variants', 'stock', id, page] as const,
  lowStock: (page: number) => ['stock', 'low', page] as const,
};

// ---------------------------------------------------------------------------
// User Story 1: products and variants
// ---------------------------------------------------------------------------

export interface ProductFilters {
  q?: string;
  categoryId?: string;
  status?: string;
  page?: number;
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function useProducts(filters: ProductFilters) {
  return useQuery({
    queryKey: productKeys.list(filters),
    queryFn: ({ signal }) =>
      api.get<Page<ProductRow>>(
        `/admin/products${query({ ...filters })}`,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

export function useProduct(id: string) {
  return useQuery({
    queryKey: productKeys.detail(id),
    queryFn: ({ signal }) =>
      api.get<ProductDetail>(`/admin/products/${id}`, signal),
  });
}

export function useCreateProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProductInput) =>
      api.post<ProductDetail>('/admin/products', input),
    onSuccess: (product) => {
      client.setQueryData(productKeys.detail(product.id), product);
      void client.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useAddVariants(productId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AddVariantsInput) =>
      api.post<ProductDetail>(`/admin/products/${productId}/variants`, input),
    onSuccess: (product) => {
      client.setQueryData(productKeys.detail(product.id), product);
      void client.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useVariantSearch(q: string) {
  return useQuery({
    queryKey: productKeys.variantSearch(q),
    queryFn: ({ signal }) =>
      api.get<VariantPick[]>(`/admin/variants${query({ q })}`, signal),
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

// ---------------------------------------------------------------------------
// User Stories 2, 3, and 7: opening balance, goods receipt, adjustment
// ---------------------------------------------------------------------------

export function useVariantStock(variantId: string, page: number) {
  return useQuery({
    queryKey: productKeys.variantStock(variantId, page),
    queryFn: ({ signal }) =>
      api.get<VariantStock>(
        `/admin/variants/${variantId}/stock${query({ page })}`,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
}

/** After any movement, balances on the product page, the list, and the history are stale. */
function useStockChanged() {
  const client = useQueryClient();
  return (stock?: VariantStock) => {
    if (stock)
      client.setQueryData(productKeys.variantStock(stock.variantId, 1), stock);
    void client.invalidateQueries({ queryKey: productKeys.all });
    void client.invalidateQueries({ queryKey: ['variants'] });
  };
}

export function useOpeningBalance(variantId: string) {
  const changed = useStockChanged();
  return useMutation({
    mutationFn: (input: OpeningBalanceInput) =>
      api.post<VariantStock>(`/admin/variants/${variantId}/opening`, input),
    onSuccess: changed,
  });
}

export function useAdjustStock(variantId: string) {
  const changed = useStockChanged();
  return useMutation({
    mutationFn: (input: AdjustmentInput) =>
      api.post<VariantStock>(`/admin/variants/${variantId}/adjustments`, input),
    onSuccess: changed,
  });
}

export function useGoodsReceipt() {
  const changed = useStockChanged();
  return useMutation({
    mutationFn: (input: GoodsReceiptInput) =>
      api.post<{ receiptId: string; movements: number }>(
        '/admin/stock/receipts',
        input,
      ),
    onSuccess: () => changed(),
  });
}

// ---------------------------------------------------------------------------
// User Story 4: photos
// ---------------------------------------------------------------------------

function useProductChanged() {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: productKeys.all });
}

/** One photo, with its color (or none for a general photo) sent before the file. */
export function uploadImage(
  productId: string,
  file: File,
  color: string | null,
) {
  const form = new FormData();
  if (color) form.append('color', color);
  form.append('file', file);
  return api.upload<ProductImageSummary>(
    `/admin/products/${productId}/images`,
    form,
  );
}

export function useUploadImage(productId: string) {
  return useMutation({
    mutationFn: ({ file, color }: { file: File; color: string | null }) =>
      uploadImage(productId, file, color),
    onSuccess: useProductChanged(),
  });
}

export function useUpdateImageColor() {
  return useMutation({
    mutationFn: ({
      imageId,
      color,
    }: {
      imageId: string;
      color: string | null;
    }) => api.patch<ProductImageSummary>(`/admin/images/${imageId}`, { color }),
    onSuccess: useProductChanged(),
  });
}

export function useReorderImages(productId: string) {
  return useMutation({
    mutationFn: (ids: string[]) =>
      api.put<void>(`/admin/products/${productId}/images/order`, { ids }),
    onSuccess: useProductChanged(),
  });
}

export function useDeleteImage() {
  return useMutation({
    mutationFn: (imageId: string) =>
      api.delete<void>(`/admin/images/${imageId}`),
    onSuccess: useProductChanged(),
  });
}

// ---------------------------------------------------------------------------
// User Story 5: categories
// ---------------------------------------------------------------------------

export function useCategories() {
  return useQuery({
    queryKey: productKeys.categories,
    queryFn: ({ signal }) =>
      api.get<CategorySummary[]>('/admin/categories', signal),
  });
}

function useCategoriesChanged() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: productKeys.categories });
    void client.invalidateQueries({ queryKey: productKeys.all });
  };
}

export function useCreateCategory() {
  return useMutation({
    mutationFn: (input: CategoryInput) =>
      api.post<CategorySummary>('/admin/categories', input),
    onSuccess: useCategoriesChanged(),
  });
}

export function useUpdateCategory() {
  return useMutation({
    mutationFn: ({ id, ...input }: CategoryUpdateInput & { id: string }) =>
      api.patch<CategorySummary>(`/admin/categories/${id}`, input),
    onSuccess: useCategoriesChanged(),
  });
}

export function useReorderCategories() {
  return useMutation({
    mutationFn: (ids: string[]) =>
      api.put<void>('/admin/categories/order', { ids }),
    onSuccess: useCategoriesChanged(),
  });
}

export function useDeleteCategory() {
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/admin/categories/${id}`),
    onSuccess: useCategoriesChanged(),
  });
}

// ---------------------------------------------------------------------------
// User Story 6: edit, archive, restore, delete
// ---------------------------------------------------------------------------

export function useUpdateProduct(productId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProductInput) =>
      api.patch<ProductDetail>(`/admin/products/${productId}`, input),
    onSuccess: (product) => {
      client.setQueryData(productKeys.detail(product.id), product);
      void client.invalidateQueries({ queryKey: productKeys.all });
      void client.invalidateQueries({ queryKey: productKeys.categories });
    },
  });
}

export function useUpdateVariant() {
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateVariantInput & { id: string }) =>
      api.patch<VariantDetail>(`/admin/variants/${id}`, input),
    onSuccess: useProductChanged(),
  });
}

export function useDeleteVariant() {
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/admin/variants/${id}`),
    onSuccess: useProductChanged(),
  });
}

export function useDeleteProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/admin/products/${id}`),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: productKeys.detail(id) });
      void client.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

// ---------------------------------------------------------------------------
// specs/011-daily-dashboard: the variants behind the low-stock counter
// ---------------------------------------------------------------------------

export function useLowStock(page: number) {
  return useQuery({
    queryKey: productKeys.lowStock(page),
    queryFn: ({ signal }) =>
      api.get<Page<LowStockRow>>(`/admin/stock/low${query({ page: page > 1 ? page : undefined })}`, signal),
    placeholderData: keepPreviousData,
  });
}
