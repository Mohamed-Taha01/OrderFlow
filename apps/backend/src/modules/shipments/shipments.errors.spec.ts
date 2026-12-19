import { HttpStatus } from '@nestjs/common';
import { shippingRefusal } from './shipments.errors';

/** A raw-query violation, as the pg driver adapter reports a function's refusal. */
function dbError(code: string, sqlState = '23514') {
  const message =
    sqlState === '23505' ? `duplicate key value violates unique constraint "${code}"` : `refused: "${code}"`;
  return {
    code: 'P2010',
    meta: { driverAdapterError: { cause: { originalCode: sqlState, originalMessage: message, kind: 'postgres' } } },
  };
}

const answer = (error: unknown) => {
  const mapped = shippingRefusal(error);
  return mapped ? { status: mapped.getStatus(), body: mapped.getResponse() } : null;
};

describe('shippingRefusal (specs/010-shipping-tracking research.md R16)', () => {
  it.each(['order_not_found', 'line_not_found', 'shipment_not_found'])('answers %s with 404', (code) => {
    expect(answer(dbError(code))).toMatchObject({ status: HttpStatus.NOT_FOUND, body: { code } });
  });

  it.each([
    ['courier_required', 'courier', 'required'],
    ['shipment_lines_invalid', 'lines', 'invalid'],
    ['shipment_quantity_mismatch', 'lines', 'quantity_mismatch'],
    ['agreement_required', 'customerAgreementNote', 'required'],
    ['agreement_not_needed', 'customerAgreementNote', 'not_needed'],
  ])('answers %s as a field error on %s', (code, field, fieldCode) => {
    expect(answer(dbError(code))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { [field]: fieldCode } },
    });
  });

  it.each([
    'order_not_in_fulfillment',
    'line_not_open',
    'line_not_reviewed',
    'line_not_packed',
    'reservation_missing',
    'shipment_status_not_allowed',
  ])('answers %s with 409 and the same code', (code) => {
    expect(answer(dbError(code))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it.each([
    ['shipments_record_rules', 'shipment_status_not_allowed'],
    ['shipment_items_line_quantity', 'line_not_open'],
  ])('answers the trigger %s as 409 %s', (trigger, code) => {
    expect(answer(dbError(trigger))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it('answers a concurrent second shipment of one line as 409 line_not_open', () => {
    expect(answer(dbError('shipment_items_store_id_order_item_id_key', '23505'))).toMatchObject({
      status: HttpStatus.CONFLICT,
      body: { code: 'line_not_open' },
    });
  });

  it('leaves anything else to the caller', () => {
    expect(answer(new Error('boom'))).toBeNull();
    expect(answer(dbError('order_stale'))).toBeNull();
  });
});
