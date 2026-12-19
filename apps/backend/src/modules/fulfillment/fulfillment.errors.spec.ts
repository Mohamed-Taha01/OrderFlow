import { HttpStatus } from '@nestjs/common';
import { preparationRefusal } from './fulfillment.errors';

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
  const mapped = preparationRefusal(error);
  return mapped ? { status: mapped.getStatus(), body: mapped.getResponse() } : null;
};

describe('preparationRefusal (specs/008-ready-list-picking contracts/database.md § Refusal codes)', () => {
  it.each(['order_not_found', 'line_not_found'])('answers %s with 404', (code) => {
    expect(answer(dbError(code))).toMatchObject({ status: HttpStatus.NOT_FOUND, body: { code } });
  });

  it.each([
    'order_not_ready',
    'preparation_already_started',
    'order_not_in_fulfillment',
    'already_current_preparer',
    'not_current_preparer',
    'line_not_open',
    'line_already_picked',
  ])('answers %s with 409 and the same code', (code) => {
    expect(answer(dbError(code))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it('answers a quantity above the line as a field error', () => {
    expect(answer(dbError('picked_above_quantity'))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { pickedQuantity: 'above_quantity' } },
    });
  });

  it('answers a short pick without a reason as a field error', () => {
    expect(answer(dbError('reason_required'))).toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'invalid_input', fields: { reason: 'required' } },
    });
  });

  it.each([
    ['picking_records_one_picked', 'line_already_picked'],
    ['stock_discrepancies_one_open', 'line_not_open'],
  ])('answers the unique index %s as 409 %s', (index, code) => {
    expect(answer(dbError(index, '23505'))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it('leaves anything else to the caller', () => {
    expect(answer(new Error('boom'))).toBeNull();
    expect(answer(dbError('some_other_rule'))).toBeNull();
  });

  it.each([
    'line_not_held',
    'case_not_open',
    'resolution_not_allowed',
    'nothing_else_to_ship',
    'adjustment_below_reserved',
    'line_not_picked',
    'line_already_reviewed',
    'reviewer_is_preparer',
    'line_not_reviewed',
    'line_already_packed',
    'disposition_required',
    'disposition_not_allowed',
  ])('answers week 9 %s with 409 and the same code', (code) => {
    expect(answer(dbError(code))).toMatchObject({ status: HttpStatus.CONFLICT, body: { code } });
  });

  it('answers the progress-once trigger as an already reviewed line', () => {
    expect(answer(dbError('order_items_progress_once'))).toMatchObject({
      status: HttpStatus.CONFLICT,
      body: { code: 'line_already_reviewed' },
    });
  });
});
