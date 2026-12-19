import {
  CATEGORY_STATUSES,
  COLLECTION_STATUSES,
  CONTACT_RESULTS,
  DEPOSIT_DISPOSITIONS,
  DEPOSIT_STATUSES,
  DISCREPANCY_RESOLUTIONS,
  DISCREPANCY_STATUSES,
  HISTORY_SUBJECTS,
  LINE_STATUSES,
  MEMBERSHIP_STATUSES,
  ORDER_SOURCES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PICKING_STATUSES,
  PRODUCT_STATUSES,
  RESERVATION_STATUSES,
  SHIPMENT_STATUSES,
  STOCK_MOVEMENT_TYPES,
  VARIANT_STATUSES,
} from '@orderflow/shared';
import * as prisma from '../../generated/prisma/enums';

/**
 * The shared value sets and the database enums must never drift apart
 * (FR-019, contracts/shared-status.md § Value sets).
 */
describe('shared value sets match the Prisma enums', () => {
  it.each<[string, readonly string[], Record<string, string>]>([
    ['OrderStatus', ORDER_STATUSES, prisma.OrderStatus],
    ['LineStatus', LINE_STATUSES, prisma.LineStatus],
    ['ShipmentStatus', SHIPMENT_STATUSES, prisma.ShipmentStatus],
    ['DepositStatus', DEPOSIT_STATUSES, prisma.DepositStatus],
    ['DepositDisposition', DEPOSIT_DISPOSITIONS, prisma.DepositDisposition],
    ['CollectionStatus', COLLECTION_STATUSES, prisma.CollectionStatus],
    ['ReservationStatus', RESERVATION_STATUSES, prisma.ReservationStatus],
    ['OrderSource', ORDER_SOURCES, prisma.OrderSource],
    ['PaymentMethod', PAYMENT_METHODS, prisma.PaymentMethod],
    ['ContactResult', CONTACT_RESULTS, prisma.ContactResult],
    ['PickingStatus', PICKING_STATUSES, prisma.PickingStatus],
    ['DiscrepancyStatus', DISCREPANCY_STATUSES, prisma.DiscrepancyStatus],
    ['DiscrepancyResolution', DISCREPANCY_RESOLUTIONS, prisma.DiscrepancyResolution],
    ['StockMovementType', STOCK_MOVEMENT_TYPES, prisma.StockMovementType],
    ['MembershipStatus', MEMBERSHIP_STATUSES, prisma.MembershipStatus],
    ['HistorySubject', HISTORY_SUBJECTS, prisma.HistorySubject],
    ['CategoryStatus', CATEGORY_STATUSES, prisma.CategoryStatus],
    ['ProductStatus', PRODUCT_STATUSES, prisma.ProductStatus],
    ['VariantStatus', VARIANT_STATUSES, prisma.VariantStatus],
  ])('%s', (_name, shared, generated) => {
    expect([...shared]).toEqual(Object.values(generated));
  });
});
