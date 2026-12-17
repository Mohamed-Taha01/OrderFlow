import { Injectable } from '@nestjs/common';
import type { CartQuote, CartQuoteRequest, Checkout, OrderConfirmation } from '@orderflow/shared';
import { isUniqueViolation } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { type CartVariant, StorefrontService } from '../catalog/storefront.service';
import { storeNotFound } from '../stores/stores.errors';
import { StoresService } from '../stores/stores.service';
import { changeReasons, quoteLines, toConfirmation } from './checkout-rules';
import { cartChanged, tooManyOrders } from './orders.errors';

/** research.md R7: storefront orders one phone may send to a store in an hour. */
const ORDERS_PER_PHONE_PER_HOUR = 3;

const CHECKOUT_KEY_UNIQUE = 'orders_store_id_checkout_key_key';

export interface PlacedOrder {
  /** `true` when this checkout key had already made the order (research.md R6). */
  replayed: boolean;
  confirmation: OrderConfirmation;
}

/**
 * The storefront's cart and order creation (specs/005-storefront-checkout
 * research.md R2–R8). The slug only picks the store; every read and write
 * runs in `withTenant(store.id)`. Prices come from the catalog, through
 * `StorefrontService`, never from the browser.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly stores: StoresService,
    private readonly storefront: StorefrontService,
    private readonly tenant: TenantService,
  ) {}

  /** Prices a cart. Writes nothing (contracts/http-api.md § the quote). */
  async quote(slug: string, request: CartQuoteRequest): Promise<CartQuote> {
    const store = await this.resolve(slug);
    return this.tenant.withTenant(store.id, async (tx) => (await this.quoteIn(tx, store, request.lines)).quote);
  }

  /**
   * Creates a storefront order, or answers the one this checkout key already
   * made. Every refusal throws before anything is written, or rolls back, so
   * no customer, order, line, history row, or number is left behind (FR-014).
   */
  async createFromStorefront(slug: string, input: Checkout): Promise<PlacedOrder> {
    const store = await this.resolve(slug);
    try {
      return await this.tenant.withTenant(store.id, (tx) => this.createIn(tx, store, input));
    } catch (error) {
      // Two sends with one key at the same moment: the second waited on the
      // unique index and lost. Answer with the order the first one made.
      if (!isUniqueViolation(error, CHECKOUT_KEY_UNIQUE)) throw error;
      const existing = await this.tenant.withTenant(store.id, (tx) =>
        this.findByKey(tx, store.id, input.checkoutKey),
      );
      if (!existing) throw error;
      return { replayed: true, confirmation: existing };
    }
  }

  private async createIn(tx: Tx, store: PublicStore, input: Checkout): Promise<PlacedOrder> {
    const existing = await this.findByKey(tx, store.id, input.checkoutKey);
    if (existing) return { replayed: true, confirmation: existing };

    // 1. Price every line as the catalog does now, and compare with what the customer saw (R8).
    const { quote, variants } = await this.quoteIn(tx, store, input.lines);
    const reasons = changeReasons(quote, input);
    if (reasons.length > 0) throw cartChanged(reasons, quote);

    // 2. One customer per phone in the store. The no-op update returns the
    //    existing row, keeps its name, and locks it until commit (R5).
    const { customer } = input;
    const [{ id: customerId }] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO customers (store_id, full_name, phone_e164)
      VALUES (${store.id}::uuid, ${customer.fullName}, ${customer.phone})
      ON CONFLICT (store_id, phone_e164) DO UPDATE SET phone_e164 = EXCLUDED.phone_e164
      RETURNING id`;

    // 3. The per-phone limit, exact under the row lock (R7).
    const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM orders
       WHERE store_id = ${store.id}::uuid
         AND customer_id = ${customerId}::uuid
         AND source = 'Storefront'
         AND created_at > now() - interval '1 hour'`;
    if (count >= ORDERS_PER_PHONE_PER_HOUR) throw tooManyOrders();

    // 4. The public number from the locked monthly counter (E-07).
    const [{ number }] = await tx.$queryRaw<{ number: string }[]>`
      SELECT allocate_order_number(${store.id}::uuid, now()) AS number`;

    // 5. The order, its lines, and its creation history row (data-model.md).
    const order = await tx.order.create({
      data: {
        storeId: store.id,
        orderNumber: number,
        customerId,
        source: 'Storefront',
        orderStatus: 'AwaitingConfirmation',
        missingFields: [],
        paymentMethod: 'Cod',
        depositStatus: 'NotRequested',
        collectionStatus: 'Pending',
        subtotal: quote.subtotal,
        shippingFee: quote.shippingFee,
        total: quote.total,
        balanceDue: quote.total,
        notes: input.notes,
        customerName: customer.fullName,
        customerPhone: customer.phone,
        governorate: customer.governorate,
        area: customer.area,
        street: customer.street,
        landmark: customer.landmark,
        createdById: null,
        checkoutKey: input.checkoutKey,
      },
      select: { id: true, orderNumber: true, createdAt: true, subtotal: true, shippingFee: true, total: true },
    });

    // Every line passed the checks above, so each has its variant, price, and total.
    const byId = new Map(variants.map((variant) => [variant.variantId, variant]));
    const lines = quote.lines.map((line) => {
      const variant = byId.get(line.variantId);
      if (!variant || line.lineTotal === null) throw new Error(`Line ${line.variantId} was not priced.`);
      return {
        storeId: store.id,
        orderId: order.id,
        variantId: variant.variantId,
        productName: variant.name,
        sku: variant.sku,
        size: variant.size,
        color: variant.color,
        catalogUnitPrice: variant.unitPrice,
        unitPrice: variant.unitPrice,
        priceOverrideReason: null,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        lineStatus: 'Open' as const,
      };
    });
    await tx.orderItem.createMany({ data: lines });

    await tx.orderStatusHistory.create({
      data: {
        storeId: store.id,
        orderId: order.id,
        subject: 'Order',
        subjectId: order.id,
        field: 'status',
        oldStatus: null,
        newStatus: 'AwaitingConfirmation',
        changedById: null,
      },
    });

    return {
      replayed: false,
      confirmation: toConfirmation(order, lines),
    };
  }

  private async quoteIn(
    tx: Tx,
    store: PublicStore,
    lines: readonly { variantId: string; quantity: number }[],
  ): Promise<{ quote: CartQuote; variants: CartVariant[] }> {
    const variants = await this.storefront.cartVariants(
      tx,
      store.id,
      lines.map((line) => line.variantId),
      store.lowStockThreshold,
    );
    return { quote: quoteLines(lines, variants, store.shippingFee), variants };
  }

  private async findByKey(tx: Tx, storeId: string, checkoutKey: string): Promise<OrderConfirmation | null> {
    const order = await tx.order.findUnique({
      where: { storeId_checkoutKey: { storeId, checkoutKey } },
      select: {
        orderNumber: true,
        createdAt: true,
        subtotal: true,
        shippingFee: true,
        total: true,
        items: {
          select: { productName: true, size: true, color: true, quantity: true, unitPrice: true, lineTotal: true },
        },
      },
    });
    return order ? toConfirmation(order, order.items) : null;
  }

  private async resolve(slug: string): Promise<PublicStore> {
    const store = await this.stores.resolvePublic(slug);
    if (!store) throw storeNotFound();
    return store;
  }
}

interface PublicStore {
  id: string;
  lowStockThreshold: number;
  shippingFee: string;
}
