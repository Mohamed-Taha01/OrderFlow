import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CourierSuggestions,
  HandOverInput,
  ShipmentActionResult,
  ShipmentStatusUpdate,
  ShippingView,
} from '@orderflow/shared';
import { api, ApiError } from '@/lib/api';

/**
 * Query keys and hooks of the shipping page (specs/010-shipping-tracking
 * contracts/http-api.md § ShipmentsAdminController). Server data lives here,
 * never in Zustand.
 */

export const shippingKeys = {
  all: ['shipments'] as const,
  order: (id: string) => ['shipments', 'order', id] as const,
  couriers: ['shipments', 'couriers'] as const,
};

export function useShipping(orderId: string) {
  return useQuery({
    queryKey: shippingKeys.order(orderId),
    queryFn: ({ signal }) => api.get<ShippingView>(`/admin/shipments/orders/${orderId}`, signal),
  });
}

/** Names this store used, the most recent first; only for a member who hands over. */
export function useCouriers(enabled: boolean) {
  return useQuery({
    queryKey: shippingKeys.couriers,
    queryFn: ({ signal }) => api.get<CourierSuggestions>('/admin/shipments/couriers', signal),
    enabled,
  });
}

/**
 * One shipping action. Success puts the returned view in the cache and
 * refreshes the order screens (keyed under `orders`) and the preparation
 * lists (under `fulfillment`), whose lines and badges it changed. A 409
 * `order_stale` carries the current view: it goes in the cache too.
 */
function useShippingAction<TInput>(orderId: string, send: (input: TInput) => Promise<ShipmentActionResult>) {
  const client = useQueryClient();
  const refreshOthers = () => {
    void client.invalidateQueries({ queryKey: ['orders'] });
    void client.invalidateQueries({ queryKey: ['fulfillment'] });
  };
  return useMutation({
    mutationFn: send,
    onSuccess: (result) => {
      client.setQueryData(shippingKeys.order(orderId), result.shipping);
      void client.invalidateQueries({ queryKey: shippingKeys.couriers });
      refreshOthers();
    },
    onError: (error) => {
      const body =
        error instanceof ApiError ? (error.body as { code?: string; shipping?: ShippingView } | undefined) : undefined;
      if (body?.code === 'order_stale' && body.shipping) {
        client.setQueryData(shippingKeys.order(orderId), body.shipping);
        refreshOthers();
      }
    },
  });
}

export function useHandOver(orderId: string) {
  return useShippingAction(orderId, (input: HandOverInput) =>
    api.post<ShipmentActionResult>(`/admin/shipments/orders/${orderId}`, input),
  );
}

export function useShipmentStatus(orderId: string) {
  return useShippingAction(orderId, ({ shipmentId, status }: { shipmentId: string; status: ShipmentStatusUpdate }) =>
    api.post<ShipmentActionResult>(`/admin/shipments/${shipmentId}/status`, { status }),
  );
}
