import { HttpStatus, Injectable } from '@nestjs/common';
import {
  customerLabel,
  maskPhone,
  normalizeEgyptianPhone,
  type TrackingLineView,
  type TrackingLookup,
  type TrackingView,
} from '@orderflow/shared';
import { ApiError } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import { OrderRegisterService } from '../orders/order-register.service';
import { storeNotFound } from '../stores/stores.errors';
import { StoresService } from '../stores/stores.service';

/** One answer for every miss, so a lookup never confirms that a number or a phone exists (R11). */
const notFound = () => new ApiError(HttpStatus.NOT_FOUND, 'order_not_found', 'Order not found.');

/**
 * Customer tracking by public order number and phone
 * (specs/010-shipping-tracking research.md R11, R13). The store comes from
 * the slug; the order is read in that store's tenant transaction through
 * `OrderRegisterService`, and only what the customer may see leaves.
 */
@Injectable()
export class TrackingService {
  constructor(
    private readonly tenant: TenantService,
    private readonly stores: StoresService,
    private readonly register: OrderRegisterService,
  ) {}

  async track(slug: string, lookup: TrackingLookup): Promise<TrackingView> {
    const store = await this.stores.resolvePublic(slug);
    if (!store) throw storeNotFound();
    const phone = normalizeEgyptianPhone(lookup.phone);
    const order = await this.tenant.withTenant(store.id, (tx) =>
      this.register.findForTracking(tx, store.id, lookup.orderNumber),
    );
    if (!order || !phone || order.customerPhone !== phone) throw notFound();

    const lineOf = (item: (typeof order.items)[number]): TrackingLineView => ({
      productName: item.productName,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
      unitPrice: item.unitPrice.toFixed(2),
    });
    const byId = new Map(order.items.map((item) => [item.id, item]));
    return {
      orderNumber: order.orderNumber,
      createdAt: order.createdAt.toISOString(),
      label: customerLabel({
        orderStatus: order.orderStatus,
        depositStatus: order.depositStatus,
        lineStatuses: order.items.map((item) => item.lineStatus),
        shipmentStatuses: order.shipments.map((shipment) => shipment.status),
      }),
      governorate: order.governorate,
      maskedPhone: maskPhone(phone),
      total: order.total.toFixed(2),
      deposit: order.depositStatus === 'NotRequested' ? null : (order.depositAmount?.toFixed(2) ?? null),
      balanceDue: order.balanceDue.toFixed(2),
      preparing:
        order.orderStatus === 'Cancelled'
          ? []
          : order.items.filter((item) => item.lineStatus === 'Open' || item.lineStatus === 'Held').map(lineOf),
      shipments: order.shipments.map((shipment) => ({
        courier: shipment.shippingCompany,
        trackingNumber: shipment.trackingNumber,
        lines: shipment.items.flatMap(({ orderItemId }) => {
          const item = byId.get(orderItemId);
          return item ? [lineOf(item)] : [];
        }),
      })),
    };
  }
}
