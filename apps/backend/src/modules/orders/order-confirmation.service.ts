import { Injectable } from '@nestjs/common';
import type {
  CancelOrderBody,
  ContactAttemptBody,
  OrderActionBody,
  OrderActionOutcome,
  OrderActionResult,
  ReservationProblemLine,
  SetDepositBody,
} from '@orderflow/shared';
import type { CurrentMember } from '../../common/auth/current-member';
import { PermissionDenialService } from '../../common/auth/permission-denial.service';
import { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';
import { Prisma } from '../../generated/prisma/client';
import { confirmationRefusal, isOrderStale } from './order-confirmation.errors';
import { OrderRegisterService } from './order-register.service';
import { orderNotFound, orderStale } from './orders.errors';

/** What every week-7 function returns (contracts/database.md § Common behaviour). */
interface FunctionResult {
  outcome: OrderActionOutcome;
  lines: ReservationProblemLine[];
}

/**
 * Confirmation, deposit, reservation, and cancellation
 * (specs/007-order-confirmation research.md R1). The database functions
 * decide and record; this service checks the permission boxes a route
 * decorator cannot express (R9), runs one function inside `withTenant`, and
 * answers with the order as it now stands.
 */
@Injectable()
export class OrderConfirmationService {
  constructor(
    private readonly tenant: TenantService,
    private readonly register: OrderRegisterService,
    private readonly denials: PermissionDenialService,
  ) {}

  /** One call (§7.3). A deposit request or a disposition also needs `orders.deposit`. */
  async recordAttempt(member: CurrentMember, id: string, body: ContactAttemptBody): Promise<OrderActionResult> {
    if (body.deposit || body.disposition) await this.denials.require(member, 'orders.deposit');
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT record_contact_attempt(
        ${id}::uuid, ${member.userId}::uuid, ${body.result}::contact_result, ${body.notes},
        ${body.deposit?.amount ?? null}::numeric, ${body.deposit?.channel ?? null}, ${body.deposit?.reference ?? null},
        ${body.disposition}::deposit_disposition, ${body.dispositionNote}, ${at}::timestamptz) AS result`,
      'deposit.amount',
    );
  }

  /** Reserve again after a shortage (research.md R6). */
  retryReservation(member: CurrentMember, id: string, body: OrderActionBody): Promise<OrderActionResult> {
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT reserve_order(${id}::uuid, ${member.userId}::uuid, ${at}::timestamptz) AS result`,
    );
  }

  /** Request or correct the deposit (§7.4). */
  setDeposit(member: CurrentMember, id: string, body: SetDepositBody): Promise<OrderActionResult> {
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT set_deposit(
        ${id}::uuid, ${member.userId}::uuid, ${body.amount}::numeric, ${body.channel}, ${body.reference},
        ${at}::timestamptz) AS result`,
    );
  }

  withdrawDeposit(member: CurrentMember, id: string, body: OrderActionBody): Promise<OrderActionResult> {
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT withdraw_deposit(${id}::uuid, ${member.userId}::uuid, ${at}::timestamptz) AS result`,
    );
  }

  receiveDeposit(member: CurrentMember, id: string, body: OrderActionBody): Promise<OrderActionResult> {
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT receive_deposit(${id}::uuid, ${member.userId}::uuid, ${at}::timestamptz) AS result`,
    );
  }

  /**
   * Cancel before courier handover (§8). Settling a received deposit is a
   * deposit action, so it also needs `orders.deposit` (research.md R9).
   */
  async cancel(member: CurrentMember, id: string, body: CancelOrderBody): Promise<OrderActionResult> {
    if (body.disposition) await this.denials.require(member, 'orders.deposit');
    return this.run(
      member,
      id,
      body.expectedUpdatedAt,
      (at) => Prisma.sql`SELECT cancel_order(
        ${id}::uuid, ${member.userId}::uuid, ${body.reason}, ${body.disposition}::deposit_disposition,
        ${body.dispositionNote}, ${at}::timestamptz) AS result`,
    );
  }

  /**
   * Runs one function in the store's transaction and reads the detail it
   * leaves. A refusal rolls everything back; `order_stale` answers with the
   * current order, read afresh (research.md R12).
   */
  private async run(
    member: CurrentMember,
    id: string,
    expectedUpdatedAt: string,
    statement: (at: Date) => Prisma.Sql,
    amountField?: string,
  ): Promise<OrderActionResult> {
    try {
      return await this.tenant.withTenant(member.storeId, async (tx: Tx) => {
        const [{ result }] = await tx.$queryRaw<{ result: FunctionResult }[]>(statement(new Date(expectedUpdatedAt)));
        const order = await this.register.detailIn(tx, member.storeId, id);
        if (!order) throw orderNotFound();
        return { outcome: result.outcome, lines: result.lines, order };
      });
    } catch (error) {
      if (isOrderStale(error)) {
        throw orderStale(await this.register.detail(member, id));
      }
      throw confirmationRefusal(error, amountField) ?? error;
    }
  }
}
