import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type {
  OrderDetail,
  Page,
  PreparationActionResult,
  PreparationOutcome,
  PreparationView,
  ReadyOrderRow,
  RecordPickBody,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { ApiError } from '../../common/errors/api-error';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { Prisma } from '../../generated/prisma/client';
import { OrderRegisterService } from '../orders/order-register.service';
import { MembersService } from '../stores/members.service';
import { lineNotFound, preparationRefusal } from './fulfillment.errors';

/** `run` has already mapped the refusal to its API answer. */
const isAlreadyStarted = (error: unknown) =>
  error instanceof ApiError &&
  (error.getResponse() as { code?: string }).code === 'preparation_already_started';

const orderNotFound = () =>
  new HttpException({ code: 'order_not_found', message: 'Order not found.' }, HttpStatus.NOT_FOUND);

/**
 * The ready list, start, takeover, and picking per line
 * (specs/008-ready-list-picking research.md R1, R2). The database functions
 * decide and record; this service runs one inside `withTenant`, maps its
 * refusal, and answers with the order as it now stands. Orders are read only
 * through `OrderRegisterService`; picking records and discrepancy cases are
 * this module's own tables.
 */
@Injectable()
export class FulfillmentService {
  constructor(
    private readonly tenant: TenantService,
    private readonly register: OrderRegisterService,
    private readonly members: MembersService,
  ) {}

  readyList(member: CurrentMember, page: number): Promise<Page<ReadyOrderRow>> {
    return this.register.readyList(member, page);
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
      if (!isAlreadyStarted(error)) throw error;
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
      async (order) => {
        if (!order.lines.some((line) => line.id === lineId)) throw lineNotFound();
      },
    );
  }

  /**
   * Runs one function in the store's transaction and reads the preparation
   * it leaves. Any refusal rolls everything back.
   */
  private async run(
    member: CurrentMember,
    id: string,
    statement: Prisma.Sql,
    precheck?: (order: OrderDetail) => Promise<void>,
  ): Promise<PreparationActionResult> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx: Tx) => {
        if (precheck) {
          const before = await this.register.detailIn(tx, member.storeId, id);
          if (!before) throw orderNotFound();
          await precheck(before);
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

  /** The order and, per line, its latest pick, whether it is picked, and its open case. */
  private async preparationIn(tx: Tx, storeId: string, id: string): Promise<PreparationView | null> {
    const order = await this.register.detailIn(tx, storeId, id);
    if (!order) return null;
    const lineIds = order.lines.map((line) => line.id);

    const picks = await tx.pickingRecord.findMany({
      where: { storeId, orderItemId: { in: lineIds } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const cases = await tx.stockDiscrepancy.findMany({
      where: { storeId, orderItemId: { in: lineIds }, status: 'Open' },
    });
    const emails = await this.members.emailsOf(tx, [
      ...picks.map((row) => row.pickedById),
      ...cases.map((row) => row.reportedById),
    ]);

    return {
      order,
      lines: order.lines.map((line) => {
        const own = picks.filter((row) => row.orderItemId === line.id);
        const latest = own.at(-1);
        const open = cases.find((row) => row.orderItemId === line.id);
        return {
          orderItemId: line.id,
          latestPick: latest
            ? {
                status: latest.status,
                expectedQuantity: latest.expectedQuantity,
                pickedQuantity: latest.pickedQuantity,
                by: { email: emails.get(latest.pickedById) ?? '' },
                at: latest.createdAt.toISOString(),
              }
            : null,
          picked: own.some((row) => row.status === 'Picked'),
          openDiscrepancy: open
            ? {
                expectedQuantity: open.expectedQuantity,
                actualQuantity: open.actualQuantity,
                reason: open.reason,
                reportedBy: { email: emails.get(open.reportedById) ?? '' },
                reportedAt: open.reportedAt.toISOString(),
              }
            : null,
        };
      }),
    };
  }
}
