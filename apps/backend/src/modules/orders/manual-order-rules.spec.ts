import type { EditLine, ManualLine } from '@orderflow/shared';
import {
  balanceDue,
  decideStatus,
  detailsChanged,
  diffEdit,
  editHistoryRows,
  newLines,
  type PricedVariant,
  quoteManual,
  RuleError,
  type StoredLine,
  totals,
} from './manual-order-rules';

function variant(extra: Partial<PricedVariant> = {}): PricedVariant {
  return {
    variantId: 'v1',
    name: 'Shirt',
    sku: 'SH-1',
    size: 'M',
    color: 'Black',
    unitPrice: '450.00',
    available: 3,
    ...extra,
  };
}

const line = (extra: Partial<ManualLine> = {}): ManualLine => ({
  variantId: 'v1',
  quantity: 1,
  unitPrice: null,
  priceReason: null,
  ...extra,
});

function stored(extra: Partial<StoredLine> = {}): StoredLine {
  return {
    id: 'l1',
    variantId: 'v1',
    productName: 'Shirt',
    sku: 'SH-1',
    size: 'M',
    color: 'Black',
    catalogUnitPrice: '450.00',
    unitPrice: '450.00',
    priceOverrideReason: null,
    quantity: 3,
    lineTotal: '1350.00',
    lineStatus: 'Open',
    ...extra,
  };
}

const edit = (extra: Partial<EditLine> = {}): EditLine => ({
  id: 'l1',
  variantId: 'v1',
  quantity: 3,
  unitPrice: null,
  priceReason: null,
  ...extra,
});

let counter = 0;
const newId = () => `new-${++counter}`;

function ruleError(fn: () => unknown): RuleError {
  try {
    fn();
  } catch (error) {
    if (error instanceof RuleError) return error;
    throw error;
  }
  throw new Error('Expected a RuleError.');
}

describe('manual order rules', () => {
  beforeEach(() => {
    counter = 0;
  });

  describe('pricing new lines (FR-015, FR-016, research.md R7)', () => {
    it('takes the catalog price and snapshots name, SKU, size, and color', () => {
      const [priced] = newLines([line({ quantity: 2 })], [variant()], newId);
      expect(priced).toEqual({
        id: 'new-1',
        variantId: 'v1',
        productName: 'Shirt',
        sku: 'SH-1',
        size: 'M',
        color: 'Black',
        catalogUnitPrice: '450.00',
        unitPrice: '450.00',
        priceOverrideReason: null,
        quantity: 2,
        lineTotal: '900.00',
      });
    });

    it('keeps a manual price with its reason beside the catalog price', () => {
      const [priced] = newLines(
        [line({ unitPrice: '300.00', priceReason: 'returning customer' })],
        [variant({ unitPrice: '350.00' })],
        newId,
      );
      expect(priced).toMatchObject({
        catalogUnitPrice: '350.00',
        unitPrice: '300.00',
        priceOverrideReason: 'returning customer',
        lineTotal: '300.00',
      });
    });

    it('treats a manual price equal to the catalog price as no manual price', () => {
      const [priced] = newLines(
        [line({ unitPrice: '450.00', priceReason: 'same' })],
        [variant()],
        newId,
      );
      expect(priced.priceOverrideReason).toBeNull();
    });

    it('allows a manual price of zero', () => {
      const [priced] = newLines(
        [line({ unitPrice: '0.00', priceReason: 'gift' })],
        [variant()],
        newId,
      );
      expect(priced).toMatchObject({ unitPrice: '0.00', lineTotal: '0.00' });
    });

    it('refuses a variant that is not for sale, with its index', () => {
      const error = ruleError(() =>
        newLines([line(), line({ variantId: 'gone' })], [variant()], newId),
      );
      expect(error).toMatchObject({ code: 'variant_not_found', index: 1 });
    });
  });

  describe('quote', () => {
    it('prices lines, shows availability, and skips lines not for sale', () => {
      const quote = quoteManual(
        [line({ quantity: 2 }), line({ variantId: 'gone' })],
        [variant()],
        '50.00',
      );
      expect(quote).toEqual({
        lines: [
          {
            variantId: 'v1',
            quantity: 2,
            catalogUnitPrice: '450.00',
            unitPrice: '450.00',
            lineTotal: '900.00',
            available: 3,
            problem: null,
          },
          {
            variantId: 'gone',
            quantity: 1,
            catalogUnitPrice: null,
            unitPrice: null,
            lineTotal: null,
            available: null,
            problem: 'not_for_sale',
          },
        ],
        subtotal: '900.00',
        shippingFee: '50.00',
        total: '950.00',
      });
    });

    it('allows a quantity above availability: confirmation decides (FR-019)', () => {
      expect(
        quoteManual([line({ quantity: 10 })], [variant()], '0.00').lines[0]
          .problem,
      ).toBeNull();
    });
  });

  describe('totals', () => {
    it('sums open lines only, then adds the fee', () => {
      expect(
        totals(
          [
            { lineTotal: '900.00', lineStatus: 'Open' },
            { lineTotal: '300.00', lineStatus: 'Open' },
            { lineTotal: '450.00', lineStatus: 'Cancelled' },
          ],
          '50.00',
        ),
      ).toEqual({ subtotal: '1200.00', total: '1250.00' });
    });
  });

  describe('status (FR-012, FR-030)', () => {
    it('makes a new order a draft when something is missing, else awaiting confirmation', () => {
      expect(decideStatus(null, ['street'])).toBe('Draft');
      expect(decideStatus(null, [])).toBe('AwaitingConfirmation');
    });

    it('completes a draft, and keeps an incomplete one a draft', () => {
      expect(decideStatus('Draft', [])).toBe('AwaitingConfirmation');
      expect(decideStatus('Draft', ['lines'])).toBe('Draft');
    });

    it('never moves an order awaiting confirmation back to draft', () => {
      expect(
        ruleError(() =>
          decideStatus('AwaitingConfirmation', ['phone', 'street']),
        ),
      ).toMatchObject({
        code: 'order_incomplete',
        fields: ['phone', 'street'],
      });
      expect(decideStatus('AwaitingConfirmation', [])).toBe(
        'AwaitingConfirmation',
      );
    });

    it('refuses any later status (BR-07)', () => {
      expect(ruleError(() => decideStatus('Ready', []))).toMatchObject({
        code: 'order_locked',
      });
      expect(ruleError(() => decideStatus('Cancelled', []))).toMatchObject({
        code: 'order_locked',
      });
    });
  });

  describe('edit diff (FR-025 to FR-029, research.md R4)', () => {
    const lines = [
      stored(),
      stored({
        id: 'l2',
        variantId: 'v2',
        sku: 'SH-2',
        quantity: 1,
        lineTotal: '450.00',
      }),
    ];
    const variants = [
      variant(),
      variant({ variantId: 'v2', sku: 'SH-2' }),
      variant({ variantId: 'v3', sku: 'SH-3' }),
    ];

    it('changes nothing when the lines are sent back as they are', () => {
      const plan = diffEdit(
        lines,
        [edit(), edit({ id: 'l2', variantId: 'v2', quantity: 1 })],
        variants,
        'Draft',
        newId,
      );
      expect(plan).toMatchObject({ added: [], updated: [], removed: [] });
      expect(plan.active).toHaveLength(2);
    });

    it('lowers and raises quantities (E-16), removes an absent line, and adds a new one', () => {
      const plan = diffEdit(
        [
          ...lines,
          stored({
            id: 'l3',
            variantId: 'v3',
            sku: 'SH-3',
            quantity: 2,
            lineTotal: '900.00',
          }),
        ],
        [
          edit({ quantity: 1 }),
          edit({ id: 'l2', variantId: 'v2', quantity: 5 }),
          edit({
            id: null,
            variantId: 'v1',
            quantity: 1,
            unitPrice: '400.00',
            priceReason: 'r',
          }),
        ],
        variants,
        'AwaitingConfirmation',
        newId,
      );
      expect(
        plan.updated.map((u) => [
          u.before.id,
          u.after.quantity,
          u.after.lineTotal,
        ]),
      ).toEqual([
        ['l1', 1, '450.00'],
        ['l2', 5, '2250.00'],
      ]);
      expect(plan.removed.map((r) => r.id)).toEqual(['l3']);
      expect(plan.added).toEqual([
        expect.objectContaining({
          id: 'new-1',
          unitPrice: '400.00',
          lineTotal: '400.00',
        }),
      ]);
      expect(plan.active.map((a) => a.lineTotal)).toEqual([
        '450.00',
        '2250.00',
        '400.00',
      ]);
    });

    it('reprices a catalog line from the catalog now, and keeps a manual price while refreshing its catalog price', () => {
      const plan = diffEdit(
        [
          stored(),
          stored({
            id: 'l2',
            variantId: 'v2',
            unitPrice: '300.00',
            catalogUnitPrice: '450.00',
            priceOverrideReason: 'r',
            quantity: 1,
            lineTotal: '300.00',
          }),
        ],
        [
          edit(),
          edit({
            id: 'l2',
            variantId: 'v2',
            quantity: 1,
            unitPrice: '300.00',
            priceReason: 'r',
          }),
        ],
        [
          variant({ unitPrice: '500.00' }),
          variant({ variantId: 'v2', unitPrice: '480.00' }),
        ],
        'Draft',
        newId,
      );
      expect(plan.updated.map((u) => u.after)).toEqual([
        {
          quantity: 3,
          catalogUnitPrice: '500.00',
          unitPrice: '500.00',
          priceOverrideReason: null,
          lineTotal: '1500.00',
        },
        {
          quantity: 1,
          catalogUnitPrice: '480.00',
          unitPrice: '300.00',
          priceOverrideReason: 'r',
          lineTotal: '300.00',
        },
      ]);
    });

    it('keeps the snapshot of a line whose variant is no longer for sale', () => {
      const plan = diffEdit([stored()], [edit()], [], 'Draft', newId);
      expect(plan.updated).toEqual([]);
      expect(plan.active[0]).toMatchObject({ id: 'l1', lineTotal: '1350.00' });
    });

    it('refuses an unknown or cancelled line id', () => {
      expect(
        ruleError(() =>
          diffEdit(lines, [edit({ id: 'nope' })], variants, 'Draft', newId),
        ),
      ).toMatchObject({
        code: 'line_not_found',
        index: 0,
      });
      expect(
        ruleError(() =>
          diffEdit(
            [stored({ lineStatus: 'Cancelled' })],
            [edit()],
            variants,
            'Draft',
            newId,
          ),
        ),
      ).toMatchObject({ code: 'line_not_found' });
    });

    it('refuses a different variant on an existing line', () => {
      expect(
        ruleError(() =>
          diffEdit(
            lines,
            [edit({ variantId: 'v3' })],
            variants,
            'Draft',
            newId,
          ),
        ),
      ).toMatchObject({ code: 'variant_changed', index: 0 });
    });

    it('refuses a new line that is not for sale', () => {
      expect(
        ruleError(() =>
          diffEdit(
            lines,
            [edit({ id: null, variantId: 'gone' })],
            variants,
            'Draft',
            newId,
          ),
        ),
      ).toMatchObject({ code: 'variant_not_found', index: 0 });
    });

    it('refuses removing the last line of an order awaiting confirmation, and lets a draft lose it', () => {
      expect(
        ruleError(() =>
          diffEdit([stored()], [], variants, 'AwaitingConfirmation', newId),
        ),
      ).toMatchObject({
        code: 'last_line',
      });
      expect(diffEdit([stored()], [], variants, 'Draft', newId).active).toEqual(
        [],
      );
    });
  });

  describe('details changed', () => {
    const before = {
      fullName: 'Mona',
      phone: '+201012345678',
      governorate: 'Cairo',
      area: 'Nasr City',
      street: '1 St',
      landmark: null,
      notes: null,
    };

    it('names each part that changed', () => {
      expect(detailsChanged(before, before)).toEqual([]);
      expect(
        detailsChanged(before, {
          ...before,
          phone: '+201112345678',
          landmark: 'bank',
          notes: 'x',
        }),
      ).toEqual(['customer', 'address', 'notes']);
    });
  });

  describe('history rows (research.md R10)', () => {
    it('writes parts, line events, and the status change, with no personal value', () => {
      const plan = diffEdit(
        [
          stored(),
          stored({
            id: 'l2',
            variantId: 'v2',
            quantity: 1,
            lineTotal: '450.00',
          }),
          stored({
            id: 'l3',
            variantId: 'v3',
            quantity: 1,
            lineTotal: '450.00',
          }),
        ],
        [
          edit({ quantity: 1 }),
          edit({
            id: 'l2',
            variantId: 'v2',
            quantity: 1,
            unitPrice: '300.00',
            priceReason: 'loyal',
          }),
          edit({
            id: null,
            variantId: 'v1',
            quantity: 1,
            unitPrice: '1.00',
            priceReason: 'x',
          }),
        ],
        [variant(), variant({ variantId: 'v2' }), variant({ variantId: 'v3' })],
        'Draft',
        newId,
      );
      const rows = editHistoryRows(
        'o1',
        ['customer', 'address'],
        plan,
        'Draft',
        'AwaitingConfirmation',
      );
      expect(rows).toEqual([
        {
          subject: 'Order',
          subjectId: 'o1',
          field: 'customer',
          oldStatus: null,
          newStatus: 'Edited',
        },
        {
          subject: 'Order',
          subjectId: 'o1',
          field: 'address',
          oldStatus: null,
          newStatus: 'Edited',
        },
        {
          subject: 'Line',
          subjectId: 'l3',
          field: 'status',
          oldStatus: 'Open',
          newStatus: 'Cancelled',
          reason: 'removed_before_confirmation',
        },
        {
          subject: 'Line',
          subjectId: 'l1',
          field: 'quantity',
          oldStatus: '3',
          newStatus: '1',
        },
        {
          subject: 'Line',
          subjectId: 'l2',
          field: 'unit_price',
          oldStatus: '450.00',
          newStatus: '300.00',
          reason: 'loyal',
        },
        {
          subject: 'Line',
          subjectId: 'new-1',
          field: 'status',
          oldStatus: null,
          newStatus: 'Open',
        },
        {
          subject: 'Order',
          subjectId: 'o1',
          field: 'status',
          oldStatus: 'Draft',
          newStatus: 'AwaitingConfirmation',
        },
      ]);
      expect(JSON.stringify(rows)).not.toContain('+20');
    });

    it('writes no row for a catalog-only reprice', () => {
      const plan = diffEdit(
        [stored()],
        [edit()],
        [variant({ unitPrice: '500.00' })],
        'Draft',
        newId,
      );
      expect(editHistoryRows('o1', [], plan, 'Draft', 'Draft')).toEqual([]);
    });
  });
});

describe('balanceDue (specs/007-order-confirmation research.md R13)', () => {
  it('is the total until a deposit is received', () => {
    expect(balanceDue('1060.00', { status: 'NotRequested', amount: null })).toBe('1060.00');
    expect(balanceDue('1060.00', { status: 'AwaitingTransfer', amount: '200.00' })).toBe('1060.00');
  });

  it('is the total less a received deposit', () => {
    expect(balanceDue('1060.00', { status: 'Received', amount: '200.00' })).toBe('860.00');
    expect(balanceDue('500.00', { status: 'Received', amount: '500.00' })).toBe('0.00');
  });
});
