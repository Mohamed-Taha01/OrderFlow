import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type CreateManualOrder,
  type EditOrder,
  type ManualLine,
  type ManualOrderQuote,
  missingFields,
  type OrderDetail,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { StorefrontService } from '../catalog/storefront.service';
import { StoresService } from '../stores/stores.service';
import {
  balanceDue,
  decideStatus,
  detailsChanged,
  diffEdit,
  editHistoryRows,
  newLines,
  type OrderDetails,
  type PricedVariant,
  quoteManual,
  RuleError,
  type StoredLine,
  totals,
} from './manual-order-rules';
import { depositAboveTotalOnEdit } from './order-confirmation.errors';
import { OrderRegisterService } from './order-register.service';
import {
  allocateNumber,
  attachCustomer,
  createOnce,
  insertHistory,
  lineRows,
} from './order-writing';
import {
  lockedByDatabase,
  orderNotFound,
  orderStale,
  ruleToApiError,
} from './orders.errors';

export interface CreatedOrder {
  /** `true` when this creation key had already made the order (research.md R9). */
  replayed: boolean;
  order: OrderDetail;
}

/**
 * Orders typed in by staff (specs/006-admin-orders US3, US4; research.md
 * R2, R7–R9). Prices come from the catalog through `StorefrontService`, the
 * fee from the store, and the status from the shared completeness rule.
 * Everything runs in one `withTenant` transaction of the member's store.
 */
@Injectable()
export class ManualOrdersService {
  constructor(
    private readonly tenant: TenantService,
    private readonly stores: StoresService,
    private readonly storefront: StorefrontService,
    private readonly register: OrderRegisterService,
  ) {}

  /** The totals preview. Writes nothing (contracts/http-api.md § quote). */
  async quote(
    member: CurrentMember,
    lines: readonly ManualLine[],
  ): Promise<ManualOrderQuote> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const { shippingFee, variants } = await this.priceIn(
        tx,
        member.storeId,
        lines,
      );
      return quoteManual(lines, variants, shippingFee);
    });
  }

  /**
   * Creates the order as `AwaitingConfirmation` when nothing is missing,
   * else as `Draft` with its missing list, or answers the order this
   * creation key already made. A refusal rolls back everything: no
   * customer, order, line, history row, or number is left (FR-015).
   */
  async create(
    member: CurrentMember,
    input: CreateManualOrder,
  ): Promise<CreatedOrder> {
    return createOnce(
      this.tenant,
      member.storeId,
      (tx) => this.createIn(tx, member, input),
      (tx) => this.replay(tx, member.storeId, input.creationKey),
    );
  }

  private async createIn(
    tx: Tx,
    member: CurrentMember,
    input: CreateManualOrder,
  ): Promise<CreatedOrder> {
    const storeId = member.storeId;
    const replayed = await this.replay(tx, storeId, input.creationKey);
    if (replayed) return replayed;

    // 1. Price every line from the catalog; a line not for sale is refused (FR-015).
    const { shippingFee, variants } = await this.priceIn(
      tx,
      storeId,
      input.lines,
    );
    let lines;
    try {
      lines = newLines(input.lines, variants, randomUUID);
    } catch (error) {
      throw error instanceof RuleError ? ruleToApiError(error) : error;
    }

    // 2. Complete or draft, from the shared rule (research.md R3).
    const { customer } = input;
    const missing = missingFields({ customer, activeLineCount: lines.length });
    const status = decideStatus(null, missing);

    // 3. The customer: the name staff typed wins; a draft without a name only
    //    attaches an existing customer (research.md R8).
    const customerId = customer.phone
      ? await attachCustomer(
          tx,
          storeId,
          customer.fullName,
          customer.phone,
          'staffName',
        )
      : null;

    // 4. The number from the locked monthly counter (E-07), then the order,
    //    its lines, and one creation history row.
    const orderNumber = await allocateNumber(tx, storeId);
    const money = totals(
      lines.map((line) => ({
        lineTotal: line.lineTotal,
        lineStatus: 'Open' as const,
      })),
      shippingFee,
    );
    const order = await tx.order.create({
      data: {
        storeId,
        orderNumber,
        customerId,
        source: input.source,
        orderStatus: status,
        missingFields: missing,
        paymentMethod: 'Cod',
        depositStatus: 'NotRequested',
        collectionStatus: 'Pending',
        subtotal: money.subtotal,
        shippingFee,
        total: money.total,
        balanceDue: money.total,
        notes: input.notes,
        customerName: customer.fullName,
        customerPhone: customer.phone,
        governorate: customer.governorate,
        area: customer.area,
        street: customer.street,
        landmark: customer.landmark,
        createdById: member.userId,
        checkoutKey: input.creationKey,
      },
      select: { id: true },
    });
    if (lines.length > 0) {
      await tx.orderItem.createMany({
        data: lineRows(storeId, order.id, lines, new Date()),
      });
    }
    await insertHistory(tx, storeId, order.id, member.userId, [
      {
        subject: 'Order',
        subjectId: order.id,
        field: 'status',
        oldStatus: null,
        newStatus: status,
      },
    ]);

    return {
      replayed: false,
      order: (await this.register.detailIn(tx, storeId, order.id))!,
    };
  }

  /**
   * Corrects an order while it is `Draft` or `AwaitingConfirmation`
   * (US4, US5; research.md R4–R7, R10): customer, address, notes, and lines,
   * repriced by the store, in one transaction under the order's row lock.
   * A completed draft moves to `AwaitingConfirmation`. Any refusal writes
   * nothing.
   */
  async edit(
    member: CurrentMember,
    id: string,
    input: EditOrder,
  ): Promise<OrderDetail> {
    try {
      return await this.tenant.withTenant(member.storeId, (tx) =>
        this.editIn(tx, member, id, input),
      );
    } catch (error) {
      if (error instanceof RuleError) throw ruleToApiError(error);
      throw lockedByDatabase(error) ?? depositAboveTotalOnEdit(error) ?? error;
    }
  }

  private async editIn(
    tx: Tx,
    member: CurrentMember,
    id: string,
    input: EditOrder,
  ): Promise<OrderDetail> {
    const storeId = member.storeId;

    // 1. Lock the order; a second editor waits here, then sees a new updated_at (R6).
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM orders WHERE store_id = ${storeId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    if (!locked) throw orderNotFound();
    const order = await tx.order.findUniqueOrThrow({
      where: { storeId_id: { storeId, id } },
      include: { items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
    });
    if (
      order.orderStatus !== 'Draft' &&
      order.orderStatus !== 'AwaitingConfirmation'
    ) {
      throw new RuleError('order_locked');
    }
    if (
      order.updatedAt.getTime() !== new Date(input.expectedUpdatedAt).getTime()
    ) {
      throw orderStale((await this.register.detailIn(tx, storeId, id))!);
    }

    // 2. The lines: kept and repriced, added, or removed, by the rules (R4, R7).
    const stored: StoredLine[] = order.items.map((item) => ({
      id: item.id,
      variantId: item.variantId,
      productName: item.productName,
      sku: item.sku,
      size: item.size,
      color: item.color,
      catalogUnitPrice: item.catalogUnitPrice.toFixed(2),
      unitPrice: item.unitPrice.toFixed(2),
      priceOverrideReason: item.priceOverrideReason,
      quantity: item.quantity,
      lineTotal: item.lineTotal.toFixed(2),
      lineStatus: item.lineStatus,
    }));
    const { shippingFee, variants } = await this.priceIn(tx, storeId, [
      ...stored,
      ...input.lines,
    ]);
    const plan = diffEdit(
      stored,
      input.lines,
      variants,
      order.orderStatus,
      randomUUID,
    );

    // 3. The status, from what is still missing (R3); an order awaiting confirmation stays complete.
    const { customer } = input;
    const missing = missingFields({
      customer,
      activeLineCount: plan.active.length,
    });
    const status = decideStatus(order.orderStatus, missing);

    // 4. The customer: the phone's customer, with the name staff typed (R8, Clarifications Q3).
    const before: OrderDetails = {
      fullName: order.customerName,
      phone: order.customerPhone,
      governorate: order.governorate,
      area: order.area,
      street: order.street,
      landmark: order.landmark,
      notes: order.notes,
    };
    const after: OrderDetails = { ...customer, notes: input.notes };
    const parts = detailsChanged(before, after);
    let customerId = order.customerId;
    if (parts.includes('customer') || (customer.phone && !customerId)) {
      customerId = customer.phone
        ? await attachCustomer(
            tx,
            storeId,
            customer.fullName,
            customer.phone,
            'staffName',
          )
        : null;
    }

    // 5. Write the lines, the order, and the history, together.
    for (const { before: line, after: next } of plan.updated) {
      await tx.orderItem.updateMany({
        where: { storeId, id: line.id },
        data: {
          quantity: next.quantity,
          catalogUnitPrice: next.catalogUnitPrice,
          unitPrice: next.unitPrice,
          priceOverrideReason: next.priceOverrideReason,
          lineTotal: next.lineTotal,
        },
      });
    }
    if (plan.removed.length > 0) {
      await tx.orderItem.updateMany({
        where: {
          storeId,
          orderId: id,
          id: { in: plan.removed.map((line) => line.id) },
        },
        data: { lineStatus: 'Cancelled' },
      });
    }
    if (plan.added.length > 0) {
      await tx.orderItem.createMany({
        data: lineRows(storeId, id, plan.added, new Date()),
      });
    }
    const money = totals(plan.active, shippingFee);
    await tx.order.update({
      where: { storeId_id: { storeId, id } },
      data: {
        orderStatus: status,
        missingFields: missing,
        customerId,
        customerName: customer.fullName,
        customerPhone: customer.phone,
        governorate: customer.governorate,
        area: customer.area,
        street: customer.street,
        landmark: customer.landmark,
        notes: input.notes,
        subtotal: money.subtotal,
        shippingFee,
        total: money.total,
        balanceDue: balanceDue(money.total, {
          status: order.depositStatus,
          amount: order.depositAmount?.toFixed(2) ?? null,
        }),
      },
    });
    await insertHistory(
      tx,
      storeId,
      id,
      member.userId,
      editHistoryRows(id, parts, plan, order.orderStatus, status),
    );

    return (await this.register.detailIn(tx, storeId, id))!;
  }

  private async replay(
    tx: Tx,
    storeId: string,
    creationKey: string,
  ): Promise<CreatedOrder | null> {
    const found = await tx.order.findUnique({
      where: { storeId_checkoutKey: { storeId, checkoutKey: creationKey } },
      select: { id: true },
    });
    if (!found) return null;
    return {
      replayed: true,
      order: (await this.register.detailIn(tx, storeId, found.id))!,
    };
  }

  /** The store's fee and the catalog's view of the named variants. */
  private async priceIn(
    tx: Tx,
    storeId: string,
    lines: readonly { variantId: string }[],
  ): Promise<{ shippingFee: string; variants: PricedVariant[] }> {
    const settings = await this.stores.orderSettings(tx, storeId);
    const variants = await this.storefront.cartVariants(
      tx,
      storeId,
      lines.map((line) => line.variantId),
      settings.lowStockThreshold,
    );
    return { shippingFee: settings.shippingFee, variants };
  }
}
