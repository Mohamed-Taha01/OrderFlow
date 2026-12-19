# Shared Contract: `@orderflow/shared` additions

The API and the admin both import these (frontend AGENTS.md: never redeclared). Text for each key
lives in `features/admin/orders/messages.ts`.

## `orders.ts` (extended)

```ts
export const CONTACT_RESULTS = ['Confirmed', 'Refused', 'NoAnswer', 'WrongNumber'] as const
export type ContactResult = (typeof CONTACT_RESULTS)[number]

export const DEPOSIT_DISPOSITIONS = ['ReturnedManually', 'Kept', 'MovedToNewOrder'] as const
export type DepositDisposition = (typeof DEPOSIT_DISPOSITIONS)[number]

export const depositInputSchema        // { amount: money > 0, ≤ 2 decimals; channel 1–60; reference? ≤ 100 }
export const contactAttemptSchema      // { expectedUpdatedAt, result, notes? ≤ 500, deposit?, disposition?, dispositionNote? ≤ 200 }
                                       //   refine: deposit only with Confirmed; disposition only with Refused
export const orderActionSchema         // { expectedUpdatedAt }  (reservation, withdraw, receive)
export const setDepositSchema          // orderActionSchema & depositInputSchema
export const cancelOrderSchema         // { expectedUpdatedAt, reason 1–200, disposition?, dispositionNote? ≤ 200 }

export type OrderActionOutcome =
  | 'ready' | 'awaiting_deposit' | 'shortage' | 'not_for_sale'
  | 'recorded' | 'updated' | 'cancelled'

export interface ReservationProblemLine { orderItemId: string; wanted: number; available: number }

export interface OrderActionResult {
  outcome: OrderActionOutcome
  lines: ReservationProblemLine[]
  order: OrderDetail
}

export interface ContactAttemptView {
  result: ContactResult
  notes: string | null
  at: string
  by: { email: string }
}

export interface DepositView {
  status: DepositStatus
  amount: string | null
  channel: string | null
  reference: string | null
  receivedBy: { email: string } | null
  receivedAt: string | null
  disposition: DepositDisposition | null
}

// OrderDetail changes
//   deposit: DepositView                                  (was { status, amount })
//   contact: { confirmed: boolean; latest: ContactAttemptView | null }
//   hasShipment: boolean
//   lines[].available: number | null                     (open lines while AwaitingConfirmation)

// TimelineEvent gains
//   'contact_attempt' | 'reserved' | 'released' | 'reservation_refused'
//   | 'deposit_requested' | 'deposit_corrected' | 'deposit_withdrawn'
//   | 'deposit_received' | 'deposit_disposition'
```

A backend test keeps `CONTACT_RESULTS` and `DEPOSIT_DISPOSITIONS` equal to the Prisma enums, as
for the status lists (E-09).

## `status/actions.ts` (new)

```ts
export type OrderAction =
  | 'recordAttempt' | 'retryReservation'
  | 'requestDeposit' | 'correctDeposit' | 'withdrawDeposit' | 'receiveDeposit'
  | 'cancel'

export interface OrderActionState {
  orderStatus: OrderStatus
  depositStatus: DepositStatus
  confirmed: boolean       // a Confirmed attempt exists
  hasShipment: boolean
}

/** What the detail offers. The database functions stay the authority (research.md R11). */
export function orderActions(
  state: OrderActionState,
  permissions: readonly PermissionKey[],
): ReadonlySet<OrderAction>
```

| Action | State | Box |
|---|---|---|
| `recordAttempt` | `AwaitingConfirmation` | `orders.confirm` |
| `retryReservation` | `AwaitingConfirmation`, confirmed, deposit not `AwaitingTransfer` | `orders.confirm` |
| `requestDeposit` | `AwaitingConfirmation`, confirmed, deposit `NotRequested` | `orders.deposit` |
| `correctDeposit`, `withdrawDeposit`, `receiveDeposit` | `AwaitingConfirmation`, deposit `AwaitingTransfer` | `orders.deposit` |
| `cancel` | not `Cancelled`, `OutForDelivery`, or `Delivered`, and no shipment | `orders.cancel` (and `orders.deposit` when the deposit is `Received`) |

## `scrub.ts`

The new bodies add no personal field. `notes`, `channel`, `reference`, and `dispositionNote` are
free text staff may fill with a name or a phone. `notes` is already scrubbed; `channel`,
`reference`, `dispositionnote`, and `reason` are added to the scrubbed keys (constitution VII,
FR-031). Phones inside any text are already redacted by `PHONE_IN_TEXT`.
