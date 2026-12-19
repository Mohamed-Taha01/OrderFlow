import { z } from 'zod';

/**
 * The permission keys of plan.md §10, defined once for the API, the web app,
 * and (by a parity test) the database CHECK on store_memberships.permissions.
 */
export const PERMISSION_KEYS = [
  'orders.create_manual',
  'orders.confirm',
  'orders.deposit',
  'payments.collect',
  'orders.cancel',
  'catalog.manage',
  'inventory.receive',
  'inventory.adjust',
  'inventory.resolve_discrepancy',
  'fulfillment.pick',
  'fulfillment.review',
  'fulfillment.pack',
  'shipping.handover',
  'shipping.update',
  'customers.read',
  'settings.manage',
  'members.manage',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const permissionKeySchema = z.enum(PERMISSION_KEYS);

/** A member's boxes: known keys, each at most once. An empty list is allowed. */
export const permissionListSchema = z
  .array(permissionKeySchema)
  .refine((keys) => new Set(keys).size === keys.length, {
    message: 'duplicate_permission',
  });

export const PRESET_NAMES = [
  'manager',
  'moderator',
  'fulfillment',
  'shipping',
] as const;

export type PresetName = (typeof PRESET_NAMES)[number];

const OWNER_ONLY_OR_DELIBERATE: readonly PermissionKey[] = [
  'fulfillment.review', // plan.md decision 5: the owner ticks review on purpose
  'settings.manage',
  'members.manage', // owner only (plan.md §10)
];

/**
 * Starting points that fill the boxes in the member form. They are not
 * stored: a member keeps only the keys that were saved (spec FR-017).
 */
export const PERMISSION_PRESETS: Readonly<
  Record<PresetName, readonly PermissionKey[]>
> = {
  manager: PERMISSION_KEYS.filter(
    (key) => !OWNER_ONLY_OR_DELIBERATE.includes(key),
  ),
  moderator: [
    'orders.create_manual',
    'orders.confirm',
    'orders.deposit',
    'orders.cancel',
    'customers.read',
  ],
  fulfillment: ['fulfillment.pick', 'fulfillment.pack'],
  shipping: ['shipping.handover', 'shipping.update', 'payments.collect'],
};

/**
 * The keys that open the preparation screen and the in-preparation list
 * (specs/009-fulfillment-close R4, FR-032). Each action still needs its own.
 */
export const PREPARATION_PERMISSION_KEYS = [
  'fulfillment.pick',
  'fulfillment.review',
  'fulfillment.pack',
  'inventory.resolve_discrepancy',
] as const satisfies readonly PermissionKey[];
