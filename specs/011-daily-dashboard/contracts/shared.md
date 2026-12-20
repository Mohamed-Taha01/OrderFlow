# Shared contract: Daily Dashboard and Store Settings

What `packages/shared` adds. The frontend and backend import these; neither redeclares them.

## `orders.ts`

```ts
export const ORDER_QUEUES = [
  'awaiting_confirmation',
  'awaiting_deposit',
  'ready',
  'in_fulfillment',
  'on_hold',
  'out_for_delivery',
] as const;
export type OrderQueue = (typeof ORDER_QUEUES)[number];

// orderListQuerySchema gains:
//   queue: z.enum(ORDER_QUEUES).optional().transform((v) => v ?? null)
```

The SQL for each queue lives in the backend only (research.md R1). The shared package holds the
names so the dashboard link, the list chip, and the API agree.

## `dashboard.ts` (new)

```ts
export interface DashboardView {
  queues: Record<OrderQueue, number>;
  lowStock: number;
  lowStockThreshold: number;
}
```

## `inventory.ts`

```ts
export const lowStockQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export interface LowStockRow {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  physical: number;
  reserved: number;
  available: number;
}
```

## `store.ts`

```ts
export const LOW_STOCK_THRESHOLD_MAX = 1000;

export const storeSettingsUpdateSchema = z
  .object({
    shippingFee: moneySchema.optional(),
    lowStockThreshold: z.number().int().min(0).max(LOW_STOCK_THRESHOLD_MAX).optional(), // a JSON number, no coercion
    requireDifferentReviewer: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'no_change',
    path: ['_'],
  });

export interface StoreSettings {
  shippingFee: string; // two decimals
  lowStockThreshold: number;
  requireDifferentReviewer: boolean;
}
```

The settings form uses the same schema through React Hook Form, sending only changed fields.

## Tests (Vitest)

- `orders.test.ts`: `queue` accepts each value, refuses an unknown one, and defaults to null.
- `store.test.ts`: fee `0`, `60`, and `60.5` are accepted and normalized; `-1`, `1.234`, and
  `abc` are refused. The threshold accepts `0` and `1000` and refuses `-1`, `1.5`, `1001`, `true`, and `"5"`. An
  empty body gives `no_change`. Unknown keys are stripped.
- `inventory.test.ts`: `lowStockQuerySchema` defaults to page 1.
