import { Injectable } from '@nestjs/common';
import {
  type ContactResult,
  type CustomerLookup,
  type DepositDisposition,
  type MissingField,
  type OrderDetail,
  type TimelineEntry,
  type TimelineEvent,
  type DepositStatus,
  type LineStatus,
  normalizeEgyptianPhone,
  ORDER_LIST_PAGE_SIZE,
  type OrderListQuery,
  ORDER_QUEUES,
  type OrderQueue,
  type OrderRow,
  type OrderSource,
  type OrderStatus,
  type Page,
  type ReadyOrderRow,
  lineCancellable,
  type ShipmentStatus,
  type ShipmentView,
  staffBadge,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { Prisma } from '../../generated/prisma/client';
import { ProductsService } from '../catalog/products.service';
import { MembersService } from '../stores/members.service';
import { OPEN_STATUSES, queuePredicate } from './order-queues';
import { orderNotFound } from './orders.errors';

/** `%`, `_`, and `\` typed in the search are matched as themselves. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

interface ListRow {
  id: string;
  order_number: string;
  created_at: Date;
  customer_name: string | null;
  customer_phone: string | null;
  source: OrderSource;
  order_status: OrderStatus;
  deposit_status: DepositStatus;
  total: string;
  line_statuses: LineStatus[];
  shipment_statuses: ShipmentStatus[];
  total_count: number;
}

/**
 * The orders register (specs/006-admin-orders research.md R11): the list,
 * the detail, and the phone lookup. Reads only; every query runs in the
 * member's store through `withTenant`, and the badge is computed by the
 * shared rule, never stored (E-09).
 */
@Injectable()
export class OrderRegisterService {
  constructor(
    private readonly tenant: TenantService,
    private readonly products: ProductsService,
    private readonly members: MembersService,
  ) {}

  async list(
    member: CurrentMember,
    query: OrderListQuery,
  ): Promise<Page<OrderRow>> {
    const storeId = member.storeId;
    const where: Prisma.Sql[] = [Prisma.sql`o.store_id = ${storeId}::uuid`];

    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      const phone = normalizeEgyptianPhone(query.q);
      const matches = [
        Prisma.sql`o.order_number ILIKE ${pattern}`,
        Prisma.sql`EXISTS (SELECT 1 FROM order_items i
                            WHERE i.store_id = o.store_id AND i.order_id = o.id AND i.sku ILIKE ${pattern})`,
      ];
      if (phone) matches.push(Prisma.sql`o.customer_phone = ${phone}`);
      where.push(Prisma.sql`(${Prisma.join(matches, ' OR ')})`);
    }
    if (query.status.length > 0) {
      where.push(
        Prisma.sql`o.order_status::text IN (${Prisma.join(query.status)})`,
      );
    }
    if (query.source.length > 0) {
      where.push(Prisma.sql`o.source::text IN (${Prisma.join(query.source)})`);
    }
    // specs/011-daily-dashboard R13: the dashboard counter's own rule.
    if (query.queue) where.push(queuePredicate(query.queue));
    // Calendar days in the store's timezone (Africa/Cairo by default).
    const zone = Prisma.sql`(SELECT timezone FROM stores WHERE id = ${storeId}::uuid)`;
    if (query.from) {
      where.push(
        Prisma.sql`o.created_at >= (${query.from}::date)::timestamp AT TIME ZONE ${zone}`,
      );
    }
    if (query.to) {
      where.push(
        Prisma.sql`o.created_at < ((${query.to}::date) + 1)::timestamp AT TIME ZONE ${zone}`,
      );
    }

    const offset = (query.page - 1) * ORDER_LIST_PAGE_SIZE;
    const rows = await this.tenant.withTenant(
      storeId,
      (tx) =>
        tx.$queryRaw<ListRow[]>`
        SELECT o.id, o.order_number, o.created_at, o.customer_name, o.customer_phone,
               o.source, o.order_status, o.deposit_status, o.total::text AS total,
               COALESCE((SELECT array_agg(i.line_status::text) FROM order_items i
                          WHERE i.store_id = o.store_id AND i.order_id = o.id), '{}') AS line_statuses,
               COALESCE((SELECT array_agg(s.status::text) FROM shipments s
                          WHERE s.store_id = o.store_id AND s.order_id = o.id), '{}') AS shipment_statuses,
               count(*) OVER ()::int AS total_count
          FROM orders o
         WHERE ${Prisma.join(where, ' AND ')}
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT ${ORDER_LIST_PAGE_SIZE} OFFSET ${offset}`,
    );

    return {
      items: rows.map((row) => ({
        id: row.id,
        orderNumber: row.order_number,
        createdAt: row.created_at.toISOString(),
        customerName: row.customer_name,
        customerPhone: row.customer_phone,
        source: row.source,
        orderStatus: row.order_status,
        badge: staffBadge({
          orderStatus: row.order_status,
          depositStatus: row.deposit_status,
          lineStatuses: row.line_statuses,
          shipmentStatuses: row.shipment_statuses,
        }),
        activeLineCount: row.line_statuses.filter(
          (status) => status !== 'Cancelled',
        ).length,
        total: row.total,
      })),
      page: query.page,
      pageSize: ORDER_LIST_PAGE_SIZE,
      total: rows[0]?.total_count ?? 0,
    };
  }

  /**
   * The dashboard's order counters (specs/011-daily-dashboard research.md
   * R2): one pass over the store's open orders, one `FILTER` per queue, with
   * the same predicates as the `queue` list filter. Runs in the caller's
   * transaction so all counters share one snapshot.
   */
  async queueCounts(tx: Tx, storeId: string): Promise<Record<OrderQueue, number>> {
    const columns = ORDER_QUEUES.map(
      (queue) => Prisma.sql`count(*) FILTER (WHERE ${queuePredicate(queue)})::int AS ${Prisma.raw(queue)}`,
    );
    const rows = await tx.$queryRaw<Record<OrderQueue, number>[]>`
      SELECT ${Prisma.join(columns, ', ')}
        FROM orders o
       WHERE o.store_id = ${storeId}::uuid
         AND o.order_status::text IN (${Prisma.join([...OPEN_STATUSES])})`;
    return Object.fromEntries(ORDER_QUEUES.map((queue) => [queue, rows[0][queue]])) as Record<OrderQueue, number>;
  }

  /**
   * The ready list (specs/008-ready-list-picking research.md R9): the store's
   * `Ready` orders, the longest waiting first. "Ready since" is the newest
   * history row that moved the order to `Ready`; an order without one (set
   * up by hand) falls back to its last change.
   */
  async readyList(member: CurrentMember, page: number): Promise<Page<ReadyOrderRow>> {
    const offset = (page - 1) * ORDER_LIST_PAGE_SIZE;
    const rows = await this.tenant.withTenant(
      member.storeId,
      (tx) =>
        tx.$queryRaw<
          {
            id: string;
            order_number: string;
            customer_name: string | null;
            deposit_status: DepositStatus;
            active_line_count: number;
            piece_count: number;
            ready_at: Date;
            total_count: number;
          }[]
        >`
        SELECT o.id, o.order_number, o.customer_name, o.deposit_status,
               lines.active_line_count, lines.piece_count,
               COALESCE(ready.at, o.updated_at) AS ready_at,
               count(*) OVER ()::int AS total_count
          FROM orders o
          CROSS JOIN LATERAL (
            SELECT count(*)::int AS active_line_count, COALESCE(sum(i.quantity), 0)::int AS piece_count
              FROM order_items i
             WHERE i.store_id = o.store_id AND i.order_id = o.id AND i.line_status <> 'Cancelled'
          ) lines
          LEFT JOIN LATERAL (
            SELECT max(h.created_at) AS at
              FROM order_status_history h
             WHERE h.store_id = o.store_id AND h.order_id = o.id
               AND h.subject = 'Order' AND h.field = 'status' AND h.new_status = 'Ready'
          ) ready ON true
         WHERE o.store_id = ${member.storeId}::uuid AND o.order_status = 'Ready'
         ORDER BY ready_at ASC, o.order_number ASC
         LIMIT ${ORDER_LIST_PAGE_SIZE} OFFSET ${offset}`,
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        orderNumber: row.order_number,
        customerName: row.customer_name,
        activeLineCount: row.active_line_count,
        pieceCount: row.piece_count,
        depositStatus: row.deposit_status,
        readyAt: row.ready_at.toISOString(),
      })),
      page,
      pageSize: ORDER_LIST_PAGE_SIZE,
      total: rows[0]?.total_count ?? 0,
    };
  }

  /** One order of the member's store, or 404 `order_not_found` (FR-006–FR-008). */
  async detail(member: CurrentMember, id: string): Promise<OrderDetail> {
    const detail = await this.tenant.withTenant(member.storeId, (tx) =>
      this.detailIn(tx, member.storeId, id),
    );
    if (!detail) throw orderNotFound();
    return detail;
  }

  /**
   * The detail read inside a transaction already open on the store, so a
   * create or an edit answers with what it just wrote. Null when the order
   * is not in this store.
   */
  async detailIn(
    tx: Tx,
    storeId: string,
    id: string,
  ): Promise<OrderDetail | null> {
    const order = await tx.order.findUnique({
      where: { storeId_id: { storeId, id } },
      include: {
        items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        // A shipment starts at courier handover (week 10).
        shipments: { select: { status: true } },
        statusHistory: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        contactAttempts: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!order) return null;

    // specs/007-order-confirmation research.md R10: which line each
    // reservation holds (for the timeline), and what is available now for
    // an order that still waits to be reserved.
    const itemIds = order.items.map((item) => item.id);
    const reservations = await tx.inventoryReservation.findMany({
      where: { storeId, orderItemId: { in: itemIds } },
      select: { id: true, orderItemId: true },
    });
    const reservationLines = new Map(
      reservations.map((row) => [row.id, row.orderItemId]),
    );
    const waiting = order.orderStatus === 'AwaitingConfirmation';
    const balances = waiting
      ? await tx.inventory.findMany({
          where: {
            storeId,
            variantId: { in: order.items.map((item) => item.variantId) },
            warehouse: { isDefault: true },
          },
          select: {
            variantId: true,
            physicalQuantity: true,
            reservedQuantity: true,
          },
        })
      : [];
    const available = new Map(
      balances.map((row) => [
        row.variantId,
        row.physicalQuantity - row.reservedQuantity,
      ]),
    );

    const photos = await this.products.variantPhotos(
      tx,
      storeId,
      order.items.map((item) => item.variantId),
    );
    // Takeover rows carry the previous and the new preparer's user ids
    // (specs/008-ready-list-picking research.md R8).
    const preparers = order.statusHistory
      .filter((row) => row.subject === 'Order' && row.field === 'preparer')
      .flatMap((row) => [row.oldStatus, row.newStatus]);
    const authors = [
      order.createdById,
      order.depositReceivedById,
      order.preparationStartedById,
      ...preparers,
      ...order.statusHistory.map((row) => row.changedById),
      ...order.contactAttempts.map((row) => row.createdById),
    ].filter((userId): userId is string => userId !== null);
    const emails = await this.members.emailsOf(tx, authors);
    const money = (value: Prisma.Decimal) => value.toFixed(2);
    const shipments = await this.shipmentsIn(tx, storeId, order.id);

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      source: order.source,
      orderStatus: order.orderStatus,
      badge: staffBadge({
        orderStatus: order.orderStatus,
        depositStatus: order.depositStatus,
        lineStatuses: order.items.map((item) => item.lineStatus),
        shipmentStatuses: order.shipments.map((shipment) => shipment.status),
      }),
      missingFields: order.missingFields as MissingField[],
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
      createdBy: order.createdById
        ? { email: emails.get(order.createdById) ?? '' }
        : null,
      customer: {
        fullName: order.customerName,
        phone: order.customerPhone,
        governorate: order.governorate,
        area: order.area,
        street: order.street,
        landmark: order.landmark,
      },
      notes: order.notes,
      lines: order.items.map((item) => ({
        id: item.id,
        variantId: item.variantId,
        imageUrl: photos.get(item.variantId)?.imageUrl ?? null,
        productName: item.productName,
        sku: item.sku,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        catalogUnitPrice: money(item.catalogUnitPrice),
        unitPrice: money(item.unitPrice),
        priceReason: item.priceOverrideReason,
        lineTotal: money(item.lineTotal),
        lineStatus: item.lineStatus,
        forSale: photos.get(item.variantId)?.forSale ?? false,
        available:
          waiting && item.lineStatus === 'Open'
            ? (available.get(item.variantId) ?? 0)
            : null,
        reviewed: item.reviewedAt !== null,
        packed: item.packedAt !== null,
        cancellable: lineCancellable(order.orderStatus, item.lineStatus),
      })),
      subtotal: money(order.subtotal),
      shippingFee: money(order.shippingFee),
      total: money(order.total),
      balanceDue: money(order.balanceDue),
      deposit: {
        status: order.depositStatus,
        amount: order.depositAmount ? money(order.depositAmount) : null,
        channel: order.depositChannel,
        reference: order.depositReference,
        receivedBy: order.depositReceivedById
          ? { email: emails.get(order.depositReceivedById) ?? '' }
          : null,
        receivedAt: order.depositReceivedAt?.toISOString() ?? null,
        disposition: order.depositDisposition as DepositDisposition | null,
      },
      contact: contactOf(order.contactAttempts, emails),
      collection: { status: order.collectionStatus },
      shipments,
      hasShipment: shipments.length > 0,
      hasDeliveredShipment: shipments.some((shipment) => shipment.status === 'Delivered'),
      preparation:
        order.preparationStartedById && order.preparationStartedAt
          ? {
              by: {
                id: order.preparationStartedById,
                email: emails.get(order.preparationStartedById) ?? '',
              },
              since: order.preparationStartedAt.toISOString(),
            }
          : null,
      timeline: timeline(
        order.statusHistory,
        order.contactAttempts,
        reservationLines,
        emails,
      ),
      editable:
        order.orderStatus === 'Draft' ||
        order.orderStatus === 'AwaitingConfirmation',
    };
  }

  /**
   * The order's shipments with their courier records, oldest first
   * (specs/010-shipping-tracking contracts/shared.md § ShipmentView). The
   * `shipments` module reads them here, so `orders` never imports it
   * (research.md R10).
   */
  async shipmentsIn(tx: Tx, storeId: string, orderId: string): Promise<ShipmentView[]> {
    const order = await tx.order.findUnique({
      where: { storeId_id: { storeId, id: orderId } },
      select: {
        customerName: true,
        customerPhone: true,
        governorate: true,
        area: true,
        street: true,
        landmark: true,
        shipments: {
          orderBy: [{ handedOverAt: 'asc' }, { id: 'asc' }],
          include: {
            items: {
              include: {
                orderItem: { select: { productName: true, sku: true, size: true, color: true, createdAt: true } },
              },
            },
          },
        },
      },
    });
    if (!order) return [];

    const emails = await this.members.emailsOf(
      tx,
      order.shipments.flatMap((shipment) =>
        [shipment.handedOverById, shipment.statusUpdatedById, shipment.customerAgreedById].filter(
          (userId): userId is string => userId !== null,
        ),
      ),
    );
    const email = (userId: string) => ({ email: emails.get(userId) ?? '' });
    const recipient = {
      recipientName: order.customerName,
      phone: order.customerPhone,
      governorate: order.governorate,
      area: order.area,
      street: order.street,
      landmark: order.landmark,
    };

    return order.shipments.map((shipment) => ({
      id: shipment.id,
      status: shipment.status,
      courier: shipment.shippingCompany,
      trackingNumber: shipment.trackingNumber,
      handedOverBy: email(shipment.handedOverById),
      handedOverAt: shipment.handedOverAt.toISOString(),
      statusUpdatedBy: shipment.statusUpdatedById ? email(shipment.statusUpdatedById) : null,
      statusUpdatedAt: shipment.statusUpdatedAt?.toISOString() ?? null,
      customerAgreement:
        shipment.customerAgreedById && shipment.customerAgreedAt && shipment.customerAgreementNote
          ? {
              by: email(shipment.customerAgreedById),
              at: shipment.customerAgreedAt.toISOString(),
              note: shipment.customerAgreementNote,
            }
          : null,
      cancellationRequested: shipment.cancellationRequested,
      recipient,
      lines: [...shipment.items]
        .sort(
          (a, b) =>
            a.orderItem.createdAt.getTime() - b.orderItem.createdAt.getTime() ||
            a.orderItemId.localeCompare(b.orderItemId),
        )
        .map((item) => ({
          orderItemId: item.orderItemId,
          productName: item.orderItem.productName,
          sku: item.orderItem.sku,
          size: item.orderItem.size,
          color: item.orderItem.color,
          quantity: item.quantity,
        })),
    }));
  }

  /**
   * What customer tracking needs of one order, by its public number, or null
   * (specs/010-shipping-tracking research.md R11, R13). Nothing else of the
   * order is read: no staff, note, area, street, or landmark.
   */
  async findForTracking(tx: Tx, storeId: string, orderNumber: string) {
    return tx.order.findUnique({
      where: { storeId_orderNumber: { storeId, orderNumber } },
      select: {
        orderNumber: true,
        createdAt: true,
        orderStatus: true,
        depositStatus: true,
        depositAmount: true,
        total: true,
        balanceDue: true,
        governorate: true,
        customerPhone: true,
        items: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            productName: true,
            size: true,
            color: true,
            quantity: true,
            unitPrice: true,
            lineStatus: true,
          },
        },
        shipments: {
          orderBy: [{ handedOverAt: 'asc' }, { id: 'asc' }],
          select: {
            status: true,
            shippingCompany: true,
            trackingNumber: true,
            items: { select: { orderItemId: true } },
          },
        },
      },
    });
  }

  /** The store's customer for a phone, with their order count (FR-023). No id leaves. */
  async lookup(member: CurrentMember, phone: string): Promise<CustomerLookup> {
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const customer = await tx.customer.findUnique({
        where: {
          storeId_phoneE164: { storeId: member.storeId, phoneE164: phone },
        },
        select: { fullName: true, _count: { select: { orders: true } } },
      });
      return customer
        ? {
            found: true,
            fullName: customer.fullName,
            orderCount: customer._count.orders,
          }
        : { found: false };
    });
  }
}

interface HistoryRecord {
  subject: string;
  subjectId: string;
  field: string;
  oldStatus: string | null;
  newStatus: string;
  changedById: string | null;
  reason: string | null;
  createdAt: Date;
}

interface AttemptRecord {
  result: ContactResult;
  notes: string | null;
  createdById: string;
  createdAt: Date;
}

/** Whether a `Confirmed` call exists, and the newest call (FR-006). */
function contactOf(
  attempts: AttemptRecord[],
  emails: Map<string, string>,
): OrderDetail['contact'] {
  const latest = attempts.at(-1);
  return {
    confirmed: attempts.some((attempt) => attempt.result === 'Confirmed'),
    latest: latest
      ? {
          result: latest.result,
          notes: latest.notes,
          at: latest.createdAt.toISOString(),
          by: { email: emails.get(latest.createdById) ?? '' },
        }
      : null,
  };
}

/** The deposit history rows of data-model.md § History rows. */
function depositEvent(
  from: string | null,
  to: string,
): TimelineEvent | undefined {
  if (to === 'Received') return 'deposit_received';
  if (to === 'NotRequested') return 'deposit_withdrawn';
  if (to === 'AwaitingTransfer')
    return from === 'AwaitingTransfer' ? 'deposit_corrected' : 'deposit_requested';
  return undefined;
}

const ORDER_PARTS: Record<string, TimelineEvent> = {
  customer: 'customer_edited',
  address: 'address_edited',
  notes: 'notes_edited',
};

/**
 * History rows as timeline entries (research.md R10). Rows of one
 * transaction share a time, so within one instant the creation comes first,
 * then the edited parts, then the lines, and a status change last: the
 * order in which the staff member's save reads.
 */
function timeline(
  rows: HistoryRecord[],
  attempts: AttemptRecord[],
  reservationLines: Map<string, string>,
  emails: Map<string, string>,
): TimelineEntry[] {
  const entries: { rank: number; index: number; entry: TimelineEntry }[] = [];
  // A call comes first in its transaction: the reservation or cancellation
  // it caused follows (specs/007-order-confirmation research.md R10).
  attempts.forEach((attempt, index) => {
    entries.push({
      rank: 0.5,
      index,
      entry: {
        at: attempt.createdAt.toISOString(),
        actor: { kind: 'member', email: emails.get(attempt.createdById) ?? '' },
        event: 'contact_attempt',
        lineId: null,
        from: null,
        to: attempt.result,
        reason: attempt.notes,
      },
    });
  });
  rows.forEach((row, index) => {
    let event: TimelineEvent | undefined;
    let rank = 1;
    let lineId: string | null = null;
    let from = row.oldStatus;
    let to = row.newStatus;
    if (row.subject === 'Order') {
      if (row.field === 'status') {
        event = row.oldStatus === null ? 'created' : 'status_changed';
        rank = row.oldStatus === null ? 0 : 3;
      } else if (row.field === 'deposit') {
        event = depositEvent(row.oldStatus, row.newStatus);
      } else if (row.field === 'deposit_disposition') {
        event = 'deposit_disposition';
        rank = 4;
      } else if (row.field === 'preparer') {
        // specs/008-ready-list-picking research.md R8: from and to are user ids.
        event = 'preparation_taken_over';
        from = row.oldStatus ? (emails.get(row.oldStatus) ?? '') : null;
        to = emails.get(row.newStatus) ?? '';
      } else {
        event = ORDER_PARTS[row.field];
      }
    } else if (row.subject === 'Shipment') {
      // Week 10 (specs/010-shipping-tracking research.md R15): the handover
      // opens its transaction; a delivery or failure precedes the order move
      // it causes; the cancellation flag follows the cancellation.
      if (row.field === 'cancellation_requested') {
        event = 'cancellation_requested';
        rank = 4;
      } else if (row.oldStatus === null) {
        event = 'handed_over';
        rank = 1.5;
      } else if (row.newStatus === 'Delivered') {
        event = 'shipment_delivered';
        rank = 2.5;
      } else if (row.newStatus === 'Failed') {
        event = 'shipment_failed';
        rank = 2.5;
      }
    } else if (row.subject === 'Reservation') {
      rank = 2;
      lineId = reservationLines.get(row.subjectId) ?? null;
      if (row.oldStatus === null && row.newStatus === 'Active') event = 'reserved';
      else if (row.newStatus === 'Released') event = 'released';
    } else if (row.subject === 'Line') {
      rank = 2;
      lineId = row.subjectId;
      if (row.field === 'reservation') event = 'reservation_refused';
      else if (row.field === 'quantity') event = 'line_quantity_changed';
      else if (row.field === 'unit_price') event = 'line_price_changed';
      // A pick: from is the expected quantity, reason the picked one (R8).
      else if (row.field === 'picking') event = row.newStatus === 'Picked' ? 'line_picked' : 'line_short';
      // Week 9 (specs/009-fulfillment-close research.md R9): to is the result,
      // the resolution, or the signed adjustment.
      else if (row.field === 'review') event = 'line_reviewed';
      else if (row.field === 'packing') event = 'line_packed';
      else if (row.field === 'stock_adjustment') {
        event = 'stock_adjusted';
        rank = 2.1;
      } else if (row.field === 'discrepancy') {
        event = 'discrepancy_resolved';
        rank = 2.2;
      } else if (row.field === 'status') {
        // A line's move follows what caused it in the same instant: the
        // pick, the release, the adjustment, the resolution.
        if (row.oldStatus !== null) rank = 2.3;
        event =
          row.oldStatus === null
            ? 'line_added'
            : row.newStatus === 'Held'
              ? 'line_held'
              : row.newStatus === 'Shipped'
                ? 'line_shipped'
              : row.newStatus === 'Cancelled' &&
                  row.reason === 'removed_before_confirmation'
                ? 'line_removed'
                : 'status_changed';
      }
    }
    // A consumed reservation has no entry of its own: `line_shipped` tells it.
    if (!event) return;
    entries.push({
      rank,
      index,
      entry: {
        at: row.createdAt.toISOString(),
        actor: row.changedById
          ? { kind: 'member', email: emails.get(row.changedById) ?? '' }
          : { kind: 'customer' },
        event,
        lineId,
        from,
        to,
        reason: row.reason,
      },
    });
  });
  return entries
    .sort(
      (a, b) =>
        a.entry.at.localeCompare(b.entry.at) ||
        a.rank - b.rank ||
        a.index - b.index,
    )
    .map(({ entry }) => entry);
}
