# Contract: `@orderflow/shared` Additions (week 2)

New public exports in `packages/shared/src/index.ts`. The backend and the frontend import
these and never redeclare them.

## Permissions: `permissions.ts`

```ts
export const PERMISSION_KEYS = [
  'orders.create_manual', 'orders.confirm', 'orders.deposit', 'payments.collect',
  'orders.cancel', 'catalog.manage', 'inventory.receive', 'inventory.adjust',
  'inventory.resolve_discrepancy', 'fulfillment.pick', 'fulfillment.review',
  'fulfillment.pack', 'shipping.handover', 'shipping.update', 'customers.read',
  'settings.manage', 'members.manage',
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export const permissionKeySchema: z.ZodEnum<...>;

export const PERMISSION_PRESETS: Record<'manager' | 'moderator' | 'fulfillment' | 'shipping',
  readonly PermissionKey[]>;
```

| Preset | Keys |
|---|---|
| manager | every key except `settings.manage`, `members.manage` |
| moderator | `orders.create_manual`, `orders.confirm`, `orders.deposit`, `orders.cancel`, `customers.read` |
| fulfillment | `fulfillment.pick`, `fulfillment.pack` |
| shipping | `shipping.handover`, `shipping.update`, `payments.collect` |

`fulfillment.review` is in no preset (plan.md decision 5). A backend test keeps the key list
equal to the database CHECK in `store_memberships`.

## Accounts: `auth.ts`

```ts
export const emailSchema;     // trim, lowercase, email
export const passwordSchema;  // string 10..128
export const registerSchema;  // { email, password }
export const signInSchema;    // { email, password: string min 1 }
export const forgotPasswordSchema; // { email }
export const resetPasswordSchema;  // { token, password }
export const acceptInvitationSchema; // { token, password }
```

## Store: `store.ts`

```ts
export const RESERVED_SLUGS = ['www','api','admin','app','s','static','assets','mail'] as const;
export const slugSchema;       // 3..40, ^[a-z0-9](-?[a-z0-9])*$, not reserved
export const storeCodeSchema;  // trim, uppercase, ^[A-Z]{4}$
export const createStoreSchema; // { name: 1..80 trimmed, slug, storeCode }
export type PublicStore;
```

## Members: `members.ts`

```ts
export const addMemberSchema;    // { email, permissions: PermissionKey[] unique }
export const updateMemberSchema; // { permissions?, status?: 'Active' | 'Disabled' }, at least one
export type MemberSummary;
export type Me;
```

The response types follow [http-api.md](./http-api.md).
