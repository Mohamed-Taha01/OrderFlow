import { HttpStatus } from '@nestjs/common';
import {
  ApiError,
  isUniqueViolation,
  uniqueViolationToFields,
  validationError,
} from './api-error';

describe('validationError', () => {
  it('maps issues to fields by path, first message wins', () => {
    const error = validationError([
      { message: 'password_too_short', path: ['password'] },
      { message: 'other', path: [{ key: 'password' }] },
      { message: 'invalid_email', path: [{ key: 'email' }] },
    ]);
    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error.getResponse()).toEqual({
      code: 'invalid_input',
      message: expect.any(String),
      fields: { password: 'password_too_short', email: 'invalid_email' },
    });
  });

  it('keeps a whole-body issue under "_"', () => {
    const error = validationError([{ message: 'at_least_one' }]);
    expect((error.getResponse() as { fields: object }).fields).toEqual({
      _: 'at_least_one',
    });
  });
});

describe('unique violations', () => {
  const adapterError = {
    code: 'P2002',
    meta: {
      driverAdapterError: {
        cause: { kind: 'UniqueConstraintViolation', constraint: { index: 'stores_slug_key' } },
      },
    },
  };

  it('recognises the constraint in the adapter details or in target', () => {
    expect(isUniqueViolation(adapterError, 'stores_slug_key')).toBe(true);
    expect(isUniqueViolation({ code: 'P2002', meta: { target: 'stores_store_code_key' } }, 'stores_store_code_key')).toBe(true);
    expect(isUniqueViolation(adapterError, 'stores_store_code_key')).toBe(false);
    expect(isUniqueViolation({ code: 'P2003' }, 'stores_slug_key')).toBe(false);
    expect(isUniqueViolation(null, 'x')).toBe(false);
  });

  it('turns a known one into 409 with the field marked taken', () => {
    const error = uniqueViolationToFields(adapterError, {
      stores_slug_key: 'slug',
      stores_store_code_key: 'storeCode',
    });
    expect(error).toBeInstanceOf(ApiError);
    expect(error?.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error?.getResponse()).toMatchObject({ code: 'slug_taken', fields: { slug: 'taken' } });
  });

  it('returns null for anything else, so the caller rethrows', () => {
    expect(uniqueViolationToFields(new Error('x'), { stores_slug_key: 'slug' })).toBeNull();
  });
});
