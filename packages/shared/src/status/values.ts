import { z } from 'zod';

/**
 * Value sets shared by the API and the web app. Each list equals the Prisma
 * enum of the same name; a backend test fails if they drift apart
 * (specs/001-data-model/contracts/shared-status.md).
 */

export const ORDER_STATUSES = [
  'Draft',
  'AwaitingConfirmation',
  'Ready',
  'InFulfillment',
  'OutForDelivery',
  'Delivered',
  'Cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const orderStatusSchema = z.enum(ORDER_STATUSES);

export const LINE_STATUSES = ['Open', 'Held', 'Shipped', 'Cancelled'] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];
export const lineStatusSchema = z.enum(LINE_STATUSES);

export const SHIPMENT_STATUSES = ['HandedOver', 'Delivered', 'Failed'] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
export const shipmentStatusSchema = z.enum(SHIPMENT_STATUSES);

export const DEPOSIT_STATUSES = [
  'NotRequested',
  'AwaitingTransfer',
  'Received',
] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];
export const depositStatusSchema = z.enum(DEPOSIT_STATUSES);

export const DEPOSIT_DISPOSITIONS = [
  'ReturnedManually',
  'Kept',
  'MovedToNewOrder',
] as const;
export type DepositDisposition = (typeof DEPOSIT_DISPOSITIONS)[number];
export const depositDispositionSchema = z.enum(DEPOSIT_DISPOSITIONS);

export const COLLECTION_STATUSES = ['Pending', 'Collected', 'Failed'] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];
export const collectionStatusSchema = z.enum(COLLECTION_STATUSES);

export const RESERVATION_STATUSES = ['Active', 'Released', 'Consumed'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const reservationStatusSchema = z.enum(RESERVATION_STATUSES);

export const ORDER_SOURCES = [
  'Storefront',
  'WhatsApp',
  'Instagram',
  'Facebook',
  'Phone',
  'Other',
] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];
export const orderSourceSchema = z.enum(ORDER_SOURCES);

export const PAYMENT_METHODS = ['Cod', 'CodWithDeposit'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const CONTACT_RESULTS = [
  'Confirmed',
  'Refused',
  'NoAnswer',
  'WrongNumber',
] as const;
export type ContactResult = (typeof CONTACT_RESULTS)[number];
export const contactResultSchema = z.enum(CONTACT_RESULTS);

export const PICKING_STATUSES = ['Picked', 'Short'] as const;
export type PickingStatus = (typeof PICKING_STATUSES)[number];
export const pickingStatusSchema = z.enum(PICKING_STATUSES);

export const DISCREPANCY_STATUSES = ['Open', 'Resolved'] as const;
export type DiscrepancyStatus = (typeof DISCREPANCY_STATUSES)[number];
export const discrepancyStatusSchema = z.enum(DISCREPANCY_STATUSES);

/** How a stock-discrepancy case closed (plan.md §7.6 step 5, E-08, E-20). */
export const DISCREPANCY_RESOLUTIONS = [
  'Adjusted',
  'ReturnedToOpen',
  'PartialShipment',
  'LineCancelled',
] as const;
export type DiscrepancyResolution = (typeof DISCREPANCY_RESOLUTIONS)[number];
export const discrepancyResolutionSchema = z.enum(DISCREPANCY_RESOLUTIONS);

export const STOCK_MOVEMENT_TYPES = [
  'Opening',
  'Receipt',
  'Adjustment',
  'ShipmentIssue',
  'ReturnInspection',
] as const;
export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];
export const stockMovementTypeSchema = z.enum(STOCK_MOVEMENT_TYPES);

export const MEMBERSHIP_STATUSES = ['Active', 'Disabled'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export const membershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);

export const HISTORY_SUBJECTS = [
  'Order',
  'Line',
  'Shipment',
  'Reservation',
] as const;
export type HistorySubject = (typeof HISTORY_SUBJECTS)[number];
export const historySubjectSchema = z.enum(HISTORY_SUBJECTS);
