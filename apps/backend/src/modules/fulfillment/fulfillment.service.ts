import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import {
  type AdjustHeldLineBody,
  type CancelHeldLineBody,
  type DepositStatus,
  type DiscrepancyView,
  type InProgressOrderRow,
  type LineStatus,
  ORDER_LIST_PAGE_SIZE,
  type OrderStatus,
  staffBadge,
  type OrderDetail,
  type Page,
  type PartialShipmentBody,
  type PreparationActionResult,
  type PreparationOutcome,
  type PreparationView,
  type ReadyOrderRow,
  type RecordPickBody,
  type ShipmentStatus,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { PermissionDenialService } from '../../common/auth/permission-denial.service';
import { ApiError } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { Prisma } from '../../generated/prisma/client';
import { InventoryService } from '../inventory/inventory.service';
import { OrderRegisterService } from '../orders/order-register.service';
import { MembersService } from '../stores/members.service';
import { StoresService } from '../stores/stores.service';
import { lineNotFound, preparationRefusal } from './fulfillment.errors';

/** `run` has already mapped the refusal to its API answer. */
const refusedWith = (error: unknown, code: string) =>
  error instanceof ApiError && (error.getResponse() as { code?: string }).code === code;

const orderNotFound = () =>
  new HttpException({ code: 'order_not_found', message: 'Order not found.' }, HttpStatus.NOT_FOUND);

/**
 * The ready list, start, takeover, and picking per line
 * (specs/008-ready-list-picking research.md R1, R2), then review, packing,
 * and discrepancy resolution (specs/009-fulfillment-close research.md R1,
 * R10). The database functions decide and record; this service runs one
 * inside `withTenant`, maps its refusal, and answers with the order as it now
 * stands. Orders are read only through `OrderRegisterService`, stock through
 * `InventoryService`, and the store's settings through `StoresService`;
 * picking records and discrepancy cases are this module's own tables.
 */
@Injectable()
export class FulfillmentService {
  constructor(
    private readonly tenant: TenantService,
    private readonly register: OrderRegisterService,
    private readonly members: MembersService,
    private readonly inventory: InventoryService,
    private readonly stores: StoresService,
    private readonly denials: PermissionDenialService,
  ) {}

  readyList(member: CurrentMember, page: number): Promise<Page<ReadyOrderRow>> {
    return this.register.readyList(member, page);
  }

  /**
   * The "in preparation" list (FR-032): orders being prepared, and cancelled
   * orders whose stock case is still open, the longest in preparation first.
   * Per order, how many lines wait on each step, so a reviewer, a packer, or
   * a resolver finds their work without the ready list.
   */
  async inProgressList(member: CurrentMember, page: number): Promise<Page<InProgressOrderRow>> {
    const offset = (page - 1) * ORDER_LIST_PAGE_SIZE;
    return this.tenant.withTenant(member.storeId, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          order_number: string;
          customer_name: string | null;
          order_status: OrderStatus;
          deposit_status: DepositStatus;
          preparer_id: string | null;
          since: Date | null;
          line_statuses: LineStatus[];
          shipment_statuses: ShipmentStatus[];
          to_pick: number;
          to_review: number;
          to_pack: number;
          to_ship: number;
          open_cases: number;
          total_count: number;
        }[]
      >`
        SELECT o.id, o.order_number, o.customer_name, o.order_status, o.deposit_status,
               o.preparation_started_by AS preparer_id, o.preparation_started_at AS since,
               lines.line_statuses,
               -- Read-only exception to module boundaries (specs/010-shipping-tracking research.md R10).
               ARRAY(SELECT s.status::text FROM shipments s WHERE s.store_id = o.store_id AND s.order_id = o.id) AS shipment_statuses,
               lines.to_pick, lines.to_review, lines.to_pack, lines.to_ship, lines.open_cases,
               count(*) OVER ()::int AS total_count
          FROM orders o
          CROSS JOIN LATERAL (
            SELECT COALESCE(array_agg(i.line_status::text), '{}') AS line_statuses,
                   count(*) FILTER (WHERE i.line_status = 'Open' AND NOT step.picked)::int AS to_pick,
                   count(*) FILTER (WHERE i.line_status = 'Open' AND step.picked AND i.reviewed_at IS NULL)::int AS to_review,
                   count(*) FILTER (WHERE i.line_status = 'Open' AND i.reviewed_at IS NOT NULL AND i.packed_at IS NULL)::int AS to_pack,
                   count(*) FILTER (WHERE i.line_status = 'Open' AND i.packed_at IS NOT NULL)::int AS to_ship,
                   count(*) FILTER (WHERE step.open_case)::int AS open_cases
              FROM order_items i
              CROSS JOIN LATERAL (
                SELECT EXISTS (SELECT 1 FROM picking_records p
                                WHERE p.store_id = i.store_id AND p.order_item_id = i.id AND p.status = 'Picked') AS picked,
                       EXISTS (SELECT 1 FROM stock_discrepancies d
                                WHERE d.store_id = i.store_id AND d.order_item_id = i.id AND d.status = 'Open') AS open_case
              ) step
             WHERE i.store_id = o.store_id AND i.order_id = o.id
          ) lines
         WHERE o.store_id = ${member.storeId}::uuid
           AND (o.order_status = 'InFulfillment' OR (o.order_status = 'Cancelled' AND lines.open_cases > 0))
         ORDER BY o.preparation_started_at ASC NULLS LAST, o.order_number ASC
         LIMIT ${ORDER_LIST_PAGE_SIZE} OFFSET ${offset}`;
      const emails = await this.members.emailsOf(
        tx,
        rows.flatMap((row) => (row.preparer_id ? [row.preparer_id] : [])),
      );
      return {
        items: rows.map((row) => ({
          id: row.id,
          orderNumber: row.order_number,
          customerName: row.customer_name,
          orderStatus: row.order_status,
          badge: staffBadge({
            orderStatus: row.order_status,
            depositStatus: row.deposit_status,
            lineStatuses: row.line_statuses,
            // A partial handover leaves an order in preparation with a shipment out.
            shipmentStatuses: row.shipment_statuses,
          }),
          preparer: row.preparer_id ? { email: emails.get(row.preparer_id) ?? '' } : null,
          since: row.since?.toISOString() ?? null,
          toPick: row.to_pick,
          toReview: row.to_review,
          toPack: row.to_pack,
          toShip: row.to_ship,
          openCases: row.open_cases,
        })),
        page,
        pageSize: ORDER_LIST_PAGE_SIZE,
        total: rows[0]?.total_count ?? 0,
      };
    });
  }

  async preparation(member: CurrentMember, id: string): Promise<PreparationView> {
    const view = await this.tenant.withTenant(member.storeId, (tx) => this.preparationIn(tx, member.storeId, id));
    if (!view) throw orderNotFound();
    return view;
  }

  /**
   * Starts a `Ready` order. A refusal because it is already being prepared
   * names the current preparer (FR-005).
   */
  async start(member: CurrentMember, id: string): Promise<PreparationActionResult> {
    try {
      return await this.run(member, id, Prisma.sql`SELECT start_preparation(${id}::uuid, ${member.userId}::uuid) AS result`);
    } catch (error) {
      if (!refusedWith(error, 'preparation_already_started')) throw error;
      const order = await this.register.detail(member, id);
      throw new HttpException(
        {
          code: 'preparation_already_started',
          message: 'This order is already being prepared.',
          preparation: order.preparation,
        },
        HttpStatus.CONFLICT,
      );
    }
  }

  takeOver(member: CurrentMember, id: string): Promise<PreparationActionResult> {
    return this.run(member, id, Prisma.sql`SELECT take_over_preparation(${id}::uuid, ${member.userId}::uuid) AS result`);
  }

  /** One pick on a line of this order; a line of another order is not found (API §pick). */
  pick(member: CurrentMember, id: string, lineId: string, body: RecordPickBody): Promise<PreparationActionResult> {
    return this.run(
      member,
      id,
      Prisma.sql`SELECT record_pick(${lineId}::uuid, ${member.userId}::uuid, ${body.pickedQuantity}::int, ${body.reason}) AS result`,
      lineId,
    );
  }

  /** Review "passed" (E-20); refused to the preparer when the store wants another reviewer. */
  review(member: CurrentMember, id: string, lineId: string): Promise<PreparationActionResult> {
    return this.run(member, id, Prisma.sql`SELECT review_line(${lineId}::uuid, ${member.userId}::uuid) AS result`, lineId);
  }

  pack(member: CurrentMember, id: string, lineId: string): Promise<PreparationActionResult> {
    return this.run(member, id, Prisma.sql`SELECT pack_line(${lineId}::uuid, ${member.userId}::uuid) AS result`, lineId);
  }

  /** "Returned to open", or the return of a line held after a partial shipment. */
  returnLine(member: CurrentMember, id: string, lineId: string): Promise<PreparationActionResult> {
    return this.run(
      member,
      id,
      Prisma.sql`SELECT return_held_line(${lineId}::uuid, ${member.userId}::uuid) AS result`,
      lineId,
    );
  }

  /**
   * "Adjusted". A refusal because stock would fall below reserved carries the
   * variant's balance, so the screen can show what is possible (API §adjust).
   */
  async adjustLine(
    member: CurrentMember,
    id: string,
    lineId: string,
    body: AdjustHeldLineBody,
  ): Promise<PreparationActionResult> {
    try {
      return await this.run(
        member,
        id,
        Prisma.sql`SELECT adjust_held_line(${lineId}::uuid, ${member.userId}::uuid, ${body.quantity}::int, ${body.reason}) AS result`,
        lineId,
      );
    } catch (error) {
      if (!refusedWith(error, 'adjustment_below_reserved')) throw error;
      const stock = await this.tenant.withTenant(member.storeId, async (tx) => {
        const order = await this.register.detailIn(tx, member.storeId, id);
        const line = order?.lines.find((candidate) => candidate.id === lineId);
        if (!line) return null;
        const balances = await this.inventory.balancesIn(tx, member.storeId, [line.variantId]);
        return balances.get(line.variantId) ?? null;
      });
      throw new HttpException(
        { ...(error as ApiError).getResponse() as object, stock },
        HttpStatus.CONFLICT,
      );
    }
  }

  agreePartial(
    member: CurrentMember,
    id: string,
    lineId: string,
    body: PartialShipmentBody,
  ): Promise<PreparationActionResult> {
    return this.run(
      member,
      id,
      Prisma.sql`SELECT agree_partial_shipment(${lineId}::uuid, ${member.userId}::uuid, ${body.note}) AS result`,
      lineId,
    );
  }

  /**
   * "Line cancelled". A disposition of a received deposit is a deposit action
   * too, so it also needs `orders.deposit`, as week 7's cancellation does.
   */
  async cancelLine(
    member: CurrentMember,
    id: string,
    lineId: string,
    body: CancelHeldLineBody,
  ): Promise<PreparationActionResult> {
    if (body.disposition) await this.denials.require(member, 'orders.deposit');
    return this.run(
      member,
      id,
      Prisma.sql`SELECT cancel_held_line(${lineId}::uuid, ${member.userId}::uuid, ${body.reason}, ${body.disposition}::deposit_disposition, ${body.dispositionNote}) AS result`,
      lineId,
    );
  }

  /**
   * Runs one function in the store's transaction and reads the preparation
   * it leaves. With `lineId`, the line must be on this order first. Any
   * refusal rolls everything back.
   */
  private async run(
    member: CurrentMember,
    id: string,
    statement: Prisma.Sql,
    lineId?: string,
  ): Promise<PreparationActionResult> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx: Tx) => {
        if (lineId) {
          const before: OrderDetail | null = await this.register.detailIn(tx, member.storeId, id);
          if (!before) throw orderNotFound();
          if (!before.lines.some((line) => line.id === lineId)) throw lineNotFound();
        }
        const [{ result }] = await tx.$queryRaw<{ result: { outcome: PreparationOutcome } }[]>(statement);
        const preparation = await this.preparationIn(tx, member.storeId, id);
        if (!preparation) throw orderNotFound();
        return { outcome: result.outcome, preparation };
      });
    } catch (error) {
      throw preparationRefusal(error) ?? error;
    }
  }

  /**
   * The order and, per line, its latest pick, whether it is picked, its case
   * (open, else the latest resolved), its review and packing, and the
   * variant's balance while the case is open.
   */
  /**
   * The latest week-9 partial-shipment agreement per line, for the shipping
   * page to pre-fill its note (specs/010-shipping-tracking research.md R5).
   */
  async partialAgreementNotes(tx: Tx, storeId: string, lineIds: string[]): Promise<Map<string, string>> {
    const rows = await tx.stockDiscrepancy.findMany({
      where: { storeId, orderItemId: { in: lineIds }, resolution: 'PartialShipment' },
      select: { orderItemId: true, resolutionNote: true },
      orderBy: [{ resolvedAt: 'asc' }, { id: 'asc' }],
    });
    const notes = new Map<string, string>();
    for (const row of rows) if (row.resolutionNote) notes.set(row.orderItemId, row.resolutionNote);
    return notes;
  }

  private async preparationIn(tx: Tx, storeId: string, id: string): Promise<PreparationView | null> {
    const order = await this.register.detailIn(tx, storeId, id);
    if (!order) return null;
    const lineIds = order.lines.map((line) => line.id);

    const picks = await tx.pickingRecord.findMany({
      where: { storeId, orderItemId: { in: lineIds } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const cases = await tx.stockDiscrepancy.findMany({
      where: { storeId, orderItemId: { in: lineIds } },
      orderBy: [{ reportedAt: 'asc' }, { id: 'asc' }],
    });
    const progress = await tx.orderItem.findMany({
      where: { storeId, id: { in: lineIds } },
      select: { id: true, reviewedById: true, reviewedAt: true, packedById: true, packedAt: true },
    });
    const emails = await this.members.emailsOf(tx, [
      ...picks.map((row) => row.pickedById),
      ...cases.flatMap((row) => [row.reportedById, ...(row.resolvedById ? [row.resolvedById] : [])]),
      ...progress.flatMap((row) => [row.reviewedById, row.packedById].filter((user): user is string => !!user)),
    ]);
    const email = (user: string) => ({ email: emails.get(user) ?? '' });

    const caseOf = (lineId: string) => {
      const own = cases.filter((row) => row.orderItemId === lineId);
      return own.find((row) => row.status === 'Open') ?? own.at(-1);
    };
    const openVariants = order.lines
      .filter((line) => caseOf(line.id)?.status === 'Open')
      .map((line) => line.variantId);
    const balances = await this.inventory.balancesIn(tx, storeId, openVariants);
    const settings = await this.stores.orderSettings(tx, storeId);

    return {
      order,
      reviewerMustDiffer: settings.requireDifferentReviewer,
      lines: order.lines.map((line) => {
        const own = picks.filter((row) => row.orderItemId === line.id);
        const latest = own.at(-1);
        const found = caseOf(line.id);
        const done = progress.find((row) => row.id === line.id);
        const view: DiscrepancyView | null = found
          ? {
              status: found.status,
              expectedQuantity: found.expectedQuantity,
              actualQuantity: found.actualQuantity,
              reason: found.reason,
              reportedBy: email(found.reportedById),
              reportedAt: found.reportedAt.toISOString(),
              resolution: found.resolution,
              resolvedBy: found.resolvedById ? email(found.resolvedById) : null,
              resolvedAt: found.resolvedAt?.toISOString() ?? null,
              note: found.resolutionNote,
            }
          : null;
        return {
          orderItemId: line.id,
          latestPick: latest
            ? {
                status: latest.status,
                expectedQuantity: latest.expectedQuantity,
                pickedQuantity: latest.pickedQuantity,
                by: email(latest.pickedById),
                at: latest.createdAt.toISOString(),
              }
            : null,
          picked: own.some((row) => row.status === 'Picked'),
          case: view,
          review:
            done?.reviewedById && done.reviewedAt ? { by: email(done.reviewedById), at: done.reviewedAt.toISOString() } : null,
          packing:
            done?.packedById && done.packedAt ? { by: email(done.packedById), at: done.packedAt.toISOString() } : null,
          stock: found?.status === 'Open' ? (balances.get(line.variantId) ?? null) : null,
        };
      }),
    };
  }
}
