import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  CancelLineInput,
  CancelOrderInput,
  ContactAttemptInput,
  CreateManualOrderInput,
  CustomerLookup,
  EditOrderInput,
  ManualOrderQuote,
  OrderActionInput,
  OrderActionResult,
  OrderDetail,
  OrderQueue,
  OrderQuoteRequestInput,
  OrderRow,
  OrderSource,
  OrderStatus,
  Page,
  SetDepositInput,
  VariantPick,
} from '@orderflow/shared';
import { api, ApiError } from '@/lib/api';

/**
 * Query keys and hooks of the admin order screens (specs/006-admin-orders
 * contracts/http-api.md). Server data lives here, never in Zustand.
 */

export interface OrderFilters {
  q: string;
  status: OrderStatus[];
  source: OrderSource[];
  from: string;
  to: string;
  /** A dashboard counter's list (specs/011-daily-dashboard R13). */
  queue: OrderQueue | null;
  page: number;
}

/** No search, no filter, the first page. */
export const NO_FILTERS: OrderFilters = {
  q: '',
  status: [],
  source: [],
  from: '',
  to: '',
  queue: null,
  page: 1,
};

/** Whether a search or any filter narrows the list. */
export function isFiltered(filters: OrderFilters): boolean {
  return Boolean(
    filters.q.trim() ||
    filters.status.length ||
    filters.source.length ||
    filters.from ||
    filters.to ||
    filters.queue,
  );
}

export const orderKeys = {
  all: ['orders'] as const,
  list: (filters: OrderFilters) => ['orders', 'list', filters] as const,
  detail: (id: string) => ['orders', 'detail', id] as const,
  quote: (body: OrderQuoteRequestInput) => ['orders', 'quote', body] as const,
  variants: (q: string) => ['orders', 'variants', q] as const,
  lookup: (phone: string) => ['orders', 'lookup', phone] as const,
};

/** `?q=…&status=a&status=b&…` in a fixed order; empty values and page 1 are left out. */
export function listQuery(filters: OrderFilters): string {
  const search = new URLSearchParams();
  if (filters.q.trim()) search.set('q', filters.q.trim());
  for (const status of filters.status) search.append('status', status);
  for (const source of filters.source) search.append('source', source);
  if (filters.from) search.set('from', filters.from);
  if (filters.to) search.set('to', filters.to);
  if (filters.queue) search.set('queue', filters.queue);
  if (filters.page > 1) search.set('page', String(filters.page));
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function useOrders(filters: OrderFilters) {
  return useQuery({
    queryKey: orderKeys.list(filters),
    queryFn: ({ signal }) =>
      api.get<Page<OrderRow>>(`/admin/orders${listQuery(filters)}`, signal),
    placeholderData: keepPreviousData,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: orderKeys.detail(id),
    queryFn: ({ signal }) =>
      api.get<OrderDetail>(`/admin/orders/${id}`, signal),
  });
}

/** The totals as the store computes them; writes nothing (research.md R7). */
export function useOrderQuote(body: OrderQuoteRequestInput, enabled: boolean) {
  return useQuery({
    queryKey: orderKeys.quote(body),
    queryFn: () => api.post<ManualOrderQuote>('/admin/orders/quote', body),
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** Published variants of published products, with price and availability. */
export function useVariantOptions(q: string) {
  return useQuery({
    queryKey: orderKeys.variants(q),
    queryFn: ({ signal }) =>
      api.get<VariantPick[]>(
        `/admin/variants?${new URLSearchParams({ q, forSale: 'true' })}`,
        signal,
      ),
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useCreateOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateManualOrderInput) =>
      api.post<OrderDetail>('/admin/orders', input),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: ['orders', 'list'] });
    },
  });
}

export function useEditOrder(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: EditOrderInput) =>
      api.patch<OrderDetail>(`/admin/orders/${id}`, input),
    onSuccess: (order) => {
      client.setQueryData(orderKeys.detail(order.id), order);
      void client.invalidateQueries({ queryKey: ['orders', 'list'] });
    },
  });
}

/** The store's customer for a normalized phone; only with `customers.read`. */
export function useCustomerLookup(phone: string | null, enabled: boolean) {
  return useQuery({
    queryKey: orderKeys.lookup(phone ?? ''),
    queryFn: ({ signal }) =>
      api.get<CustomerLookup>(
        `/admin/customers/lookup?${new URLSearchParams({ phone: phone ?? '' })}`,
        signal,
      ),
    enabled: enabled && phone !== null,
    retry: false,
  });
}

/**
 * One confirmation action (specs/007-order-confirmation contracts/http-api.md).
 * Success puts the returned detail in the cache and refreshes the lists. A
 * 409 `order_stale` carries the current detail: it goes in the cache too, and
 * the error is rethrown so the panel can say the order changed (research.md R6).
 */
function useOrderAction<TInput>(
  id: string,
  send: (input: TInput) => Promise<OrderActionResult>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (result) => {
      client.setQueryData(orderKeys.detail(id), result.order);
      void client.invalidateQueries({ queryKey: ['orders', 'list'] });
    },
    onError: (error) => {
      const body =
        error instanceof ApiError
          ? (error.body as { code?: string; order?: OrderDetail } | undefined)
          : undefined;
      if (body?.code === 'order_stale' && body.order) {
        client.setQueryData(orderKeys.detail(id), body.order);
        void client.invalidateQueries({ queryKey: ['orders', 'list'] });
      }
    },
  });
}

const path = (id: string, rest: string) => `/admin/orders/${id}/${rest}`;

export function useRecordAttempt(id: string) {
  return useOrderAction(id, (input: ContactAttemptInput) =>
    api.post<OrderActionResult>(path(id, 'contact-attempts'), input),
  );
}

export function useRetryReservation(id: string) {
  return useOrderAction(id, (input: OrderActionInput) =>
    api.post<OrderActionResult>(path(id, 'reservation'), input),
  );
}

export function useSetDeposit(id: string) {
  return useOrderAction(id, (input: SetDepositInput) =>
    api.put<OrderActionResult>(path(id, 'deposit'), input),
  );
}

export function useWithdrawDeposit(id: string) {
  return useOrderAction(id, (input: OrderActionInput) =>
    api.post<OrderActionResult>(path(id, 'deposit/withdraw'), input),
  );
}

export function useReceiveDeposit(id: string) {
  return useOrderAction(id, (input: OrderActionInput) =>
    api.post<OrderActionResult>(path(id, 'deposit/receive'), input),
  );
}

export function useCancelOrder(id: string) {
  return useOrderAction(id, (input: CancelOrderInput) =>
    api.post<OrderActionResult>(path(id, 'cancel'), input),
  );
}

/** One unshipped line (specs/010-shipping-tracking E-21). */
export function useCancelLine(id: string) {
  return useOrderAction(id, ({ lineId, ...input }: CancelLineInput & { lineId: string }) =>
    api.post<OrderActionResult>(path(id, `lines/${lineId}/cancel`), input),
  );
}
