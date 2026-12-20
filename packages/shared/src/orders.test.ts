import { describe, expect, it } from 'vitest';
import {
  createManualOrderSchema,
  type CreateManualOrderInput,
  editOrderSchema,
  MANUAL_SOURCES,
  missingFields,
  ORDER_QUEUES,
  orderListQuerySchema,
} from './orders';

const id = (n: number) =>
  `7c1e4d2a-0000-4000-8000-${String(n).padStart(12, '0')}`;

const complete = {
  fullName: 'منى أحمد',
  phone: '01012345678',
  governorate: 'Cairo',
  area: 'مدينة نصر',
  street: '12 شارع مكرم عبيد',
  landmark: null,
};

function body(
  overrides: Partial<CreateManualOrderInput> = {},
): CreateManualOrderInput {
  return {
    creationKey: id(999),
    source: 'WhatsApp',
    customer: complete,
    notes: null,
    lines: [{ variantId: id(1), quantity: 2 }],
    ...overrides,
  };
}

function issues(
  input: unknown,
  schema = createManualOrderSchema,
): Record<string, string> {
  const result = schema.safeParse(input);
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
  );
}

describe('MANUAL_SOURCES', () => {
  it('offers the five staff sources and never Storefront', () => {
    expect(MANUAL_SOURCES).toEqual([
      'WhatsApp',
      'Instagram',
      'Facebook',
      'Phone',
      'Other',
    ]);
  });
});

describe('createManualOrderSchema', () => {
  it('accepts a complete order and normalizes the phone', () => {
    const parsed = createManualOrderSchema.parse(body());
    expect(parsed.customer.phone).toBe('+201012345678');
    expect(parsed.lines).toEqual([
      { variantId: id(1), quantity: 2, unitPrice: null, priceReason: null },
    ]);
  });

  it('accepts a draft: every customer field null or blank, and no lines', () => {
    const parsed = createManualOrderSchema.parse(
      body({
        customer: {
          fullName: '  ',
          phone: null,
          governorate: '',
          area: null,
          street: undefined,
          landmark: null,
        },
        lines: [],
      }),
    );
    expect(parsed.customer).toEqual({
      fullName: null,
      phone: null,
      governorate: null,
      area: null,
      street: null,
      landmark: null,
    });
    expect(parsed.lines).toEqual([]);
  });

  it('accepts a body with no customer at all', () => {
    const { customer: _customer, ...rest } = body();
    expect(createManualOrderSchema.parse(rest).customer.fullName).toBeNull();
  });

  it('requires a source, and refuses Storefront', () => {
    const { source: _source, ...rest } = body();
    expect(issues(rest).source).toBe('invalid_source');
    expect(issues(body({ source: 'Storefront' as never })).source).toBe(
      'invalid_source',
    );
  });

  it('refuses a present but invalid value instead of treating it as missing', () => {
    expect(
      issues(body({ customer: { ...complete, phone: '0101234' } }))[
        'customer.phone'
      ],
    ).toBe('invalid_phone');
    expect(
      issues(body({ customer: { ...complete, governorate: 'Atlantis' } }))[
        'customer.governorate'
      ],
    ).toBe('invalid_governorate');
    expect(
      issues(body({ customer: { ...complete, fullName: 'م' } }))[
        'customer.fullName'
      ],
    ).toBe('too_short');
    expect(
      issues(body({ customer: { ...complete, street: 'x'.repeat(201) } }))[
        'customer.street'
      ],
    ).toBe('too_long');
  });

  it('limits lines to 50 and quantities to 1–999', () => {
    const many = Array.from({ length: 51 }, (_, n) => ({
      variantId: id(n + 1),
      quantity: 1,
    }));
    expect(issues(body({ lines: many })).lines).toBe('too_many_lines');
    expect(
      issues(body({ lines: [{ variantId: id(1), quantity: 0 }] }))[
        'lines.0.quantity'
      ],
    ).toBe('invalid_quantity');
    expect(
      issues(body({ lines: [{ variantId: id(1), quantity: 1000 }] }))[
        'lines.0.quantity'
      ],
    ).toBe('invalid_quantity');
    expect(
      issues(body({ lines: [{ variantId: id(1), quantity: 999 }] })),
    ).toEqual({});
  });

  it('requires a reason with a manual price, and normalizes the price to two decimals', () => {
    expect(
      issues(
        body({ lines: [{ variantId: id(1), quantity: 1, unitPrice: '300' }] }),
      )['lines.0.priceReason'],
    ).toBe('reason_required');
    const parsed = createManualOrderSchema.parse(
      body({
        lines: [
          {
            variantId: id(1),
            quantity: 1,
            unitPrice: '300.5',
            priceReason: ' عميلة دائمة ',
          },
        ],
      }),
    );
    expect(parsed.lines[0]).toMatchObject({
      unitPrice: '300.50',
      priceReason: 'عميلة دائمة',
    });
  });

  it('allows a manual price of zero and refuses a negative one', () => {
    expect(
      issues(
        body({
          lines: [
            {
              variantId: id(1),
              quantity: 1,
              unitPrice: '0',
              priceReason: 'هدية',
            },
          ],
        }),
      ),
    ).toEqual({});
    expect(
      issues(
        body({
          lines: [
            {
              variantId: id(1),
              quantity: 1,
              unitPrice: '-1',
              priceReason: 'x',
            },
          ],
        }),
      )['lines.0.unitPrice'],
    ).toBe('money_invalid');
  });

  it('drops a reason sent without a manual price', () => {
    const parsed = createManualOrderSchema.parse(
      body({
        lines: [{ variantId: id(1), quantity: 1, priceReason: 'stray' }],
      }),
    );
    expect(parsed.lines[0].priceReason).toBeNull();
  });

  it('refuses two lines of one variant at the same price, and allows them at different prices', () => {
    expect(
      issues(
        body({
          lines: [
            { variantId: id(1), quantity: 1 },
            { variantId: id(1), quantity: 2 },
          ],
        }),
      )['lines.1.variantId'],
    ).toBe('duplicate_line');
    expect(
      issues(
        body({
          lines: [
            { variantId: id(1), quantity: 1 },
            {
              variantId: id(1),
              quantity: 1,
              unitPrice: '300.00',
              priceReason: 'خصم',
            },
          ],
        }),
      ),
    ).toEqual({});
  });
});

describe('editOrderSchema', () => {
  const edit = {
    expectedUpdatedAt: '2026-12-18T09:12:00.000Z',
    customer: complete,
    notes: null,
    lines: [
      { id: id(50), variantId: id(1), quantity: 1 },
      { variantId: id(2), quantity: 3 },
    ],
  };

  it('accepts existing line ids and new lines', () => {
    const parsed = editOrderSchema.parse(edit);
    expect(parsed.lines[0].id).toBe(id(50));
    expect(parsed.lines[1].id).toBeNull();
  });

  it('requires expectedUpdatedAt', () => {
    const { expectedUpdatedAt: _at, ...rest } = edit;
    expect(issues(rest, editOrderSchema as never).expectedUpdatedAt).toBe(
      'required',
    );
  });

  it('refuses the same line id twice', () => {
    expect(
      issues(
        {
          ...edit,
          lines: [
            { id: id(50), variantId: id(1), quantity: 1 },
            { id: id(50), variantId: id(1), quantity: 2 },
          ],
        },
        editOrderSchema as never,
      )['lines.1.id'],
    ).toBe('duplicate_line');
  });
});

describe('missingFields', () => {
  const full = {
    fullName: 'منى',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'a',
    street: 's',
  };

  it('is empty for a complete order', () => {
    expect(missingFields({ customer: full, activeLineCount: 1 })).toEqual([]);
  });

  it('lists every missing item in a fixed order', () => {
    expect(missingFields({ customer: {}, activeLineCount: 0 })).toEqual([
      'full_name',
      'phone',
      'governorate',
      'area',
      'street',
      'lines',
    ]);
    expect(
      missingFields({
        customer: { ...full, governorate: null, street: '' },
        activeLineCount: 2,
      }),
    ).toEqual(['governorate', 'street']);
    expect(missingFields({ customer: full, activeLineCount: 0 })).toEqual([
      'lines',
    ]);
  });
});

describe('orderListQuerySchema', () => {
  it('reads repeated status and source, dates, and the page', () => {
    expect(
      orderListQuerySchema.parse({
        q: ' RUNX ',
        status: ['Draft', 'AwaitingConfirmation'],
        source: 'WhatsApp',
        from: '2026-12-01',
        to: '2026-12-18',
        page: '2',
      }),
    ).toEqual({
      q: 'RUNX',
      status: ['Draft', 'AwaitingConfirmation'],
      source: ['WhatsApp'],
      from: '2026-12-01',
      to: '2026-12-18',
      queue: null,
      page: 2,
    });
  });

  it('defaults to page 1 with no filters', () => {
    expect(orderListQuerySchema.parse({})).toEqual({
      q: null,
      status: [],
      source: [],
      from: null,
      to: null,
      queue: null,
      page: 1,
    });
  });

  it.each(ORDER_QUEUES)('takes the dashboard queue %s (specs/011-daily-dashboard R13)', (queue) => {
    expect(orderListQuerySchema.parse({ queue }).queue).toBe(queue);
  });

  it('refuses an unknown queue on the queue field', () => {
    const result = orderListQuerySchema.safeParse({ queue: 'Shipped' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['queue']);
  });

  it('names the six order queues of the dashboard', () => {
    expect([...ORDER_QUEUES]).toEqual([
      'awaiting_confirmation',
      'awaiting_deposit',
      'ready',
      'in_fulfillment',
      'on_hold',
      'out_for_delivery',
    ]);
  });

  it('refuses an unknown status, a bad date, and from after to', () => {
    expect(orderListQuerySchema.safeParse({ status: 'Shipped' }).success).toBe(
      false,
    );
    expect(orderListQuerySchema.safeParse({ from: '2026-13-01' }).success).toBe(
      false,
    );
    expect(
      orderListQuerySchema.safeParse({ from: '2026-12-18', to: '2026-12-01' })
        .success,
    ).toBe(false);
  });
});
