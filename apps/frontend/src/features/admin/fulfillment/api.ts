import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdjustHeldLineBody,
  CancelHeldLineBody,
  InProgressOrderRow,
  Page,
  PartialShipmentBody,
  PreparationActionResult,
  PreparationView,
  ReadyOrderRow,
  RecordPickInput,
} from '@orderflow/shared';
import { api } from '@/lib/api';

/**
 * Query keys and hooks of the ready list and preparation screens
 * (specs/008-ready-list-picking contracts/http-api.md). Server data lives
 * here, never in Zustand.
 */

export const fulfillmentKeys = {
  all: ['fulfillment'] as const,
  ready: (page: number) => ['fulfillment', 'ready', page] as const,
  inProgress: (page: number) => ['fulfillment', 'in-progress', page] as const,
  preparation: (id: string) => ['fulfillment', 'preparation', id] as const,
};

export function useReadyList(page: number) {
  return useQuery({
    queryKey: fulfillmentKeys.ready(page),
    queryFn: ({ signal }) =>
      api.get<Page<ReadyOrderRow>>(`/admin/fulfillment/ready${page > 1 ? `?page=${page}` : ''}`, signal),
    placeholderData: keepPreviousData,
  });
}

export function useInProgressList(page: number) {
  return useQuery({
    queryKey: fulfillmentKeys.inProgress(page),
    queryFn: ({ signal }) =>
      api.get<Page<InProgressOrderRow>>(`/admin/fulfillment/in-progress${page > 1 ? `?page=${page}` : ''}`, signal),
    placeholderData: keepPreviousData,
  });
}

export function usePreparation(id: string) {
  return useQuery({
    queryKey: fulfillmentKeys.preparation(id),
    queryFn: ({ signal }) => api.get<PreparationView>(`/admin/fulfillment/orders/${id}`, signal),
  });
}

/**
 * One preparation action. Success puts the returned view in the cache; the
 * ready list and the order screens (keyed under `orders`) are refreshed. A
 * refusal refreshes the view too, so the screen shows who prepares it now.
 */
function usePreparationAction<TInput>(id: string, send: (input: TInput) => Promise<PreparationActionResult>) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['fulfillment', 'ready'] });
    void client.invalidateQueries({ queryKey: ['fulfillment', 'in-progress'] });
    void client.invalidateQueries({ queryKey: ['orders'] });
  };
  return useMutation({
    mutationFn: send,
    onSuccess: (result) => {
      client.setQueryData(fulfillmentKeys.preparation(id), result.preparation);
      refresh();
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: fulfillmentKeys.preparation(id) });
      refresh();
    },
  });
}

const path = (id: string, rest: string) => `/admin/fulfillment/orders/${id}/${rest}`;

export function useStartPreparation(id: string) {
  return usePreparationAction(id, () => api.post<PreparationActionResult>(path(id, 'start'), {}));
}

export function useTakeOver(id: string) {
  return usePreparationAction(id, () => api.post<PreparationActionResult>(path(id, 'takeover'), {}));
}

export function useRecordPick(id: string) {
  return usePreparationAction(id, ({ lineId, ...input }: RecordPickInput & { lineId: string }) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/pick`), input),
  );
}

type OnLine<T = object> = T & { lineId: string };

export function useReviewLine(id: string) {
  return usePreparationAction(id, ({ lineId }: OnLine) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/review`), {}),
  );
}

export function usePackLine(id: string) {
  return usePreparationAction(id, ({ lineId }: OnLine) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/pack`), {}),
  );
}

export function useReturnLine(id: string) {
  return usePreparationAction(id, ({ lineId }: OnLine) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/return`), {}),
  );
}

export function useAdjustLine(id: string) {
  return usePreparationAction(id, ({ lineId, ...body }: OnLine<AdjustHeldLineBody>) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/adjust`), body),
  );
}

export function useAgreePartial(id: string) {
  return usePreparationAction(id, ({ lineId, ...body }: OnLine<PartialShipmentBody>) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/partial-shipment`), body),
  );
}

export function useCancelLine(id: string) {
  return usePreparationAction(id, ({ lineId, ...body }: OnLine<CancelHeldLineBody>) =>
    api.post<PreparationActionResult>(path(id, `lines/${lineId}/cancel`), body),
  );
}
