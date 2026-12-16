import { z } from 'zod';
import { emailSchema } from './auth';
import { type PermissionKey, permissionListSchema } from './permissions';

/** `GET /api/auth/me` (contracts/http-api.md § Auth). */
export interface Me {
  user: { id: string; email: string; emailVerified: boolean };
  /**
   * The account has a store, but its membership or the store is disabled:
   * the admin shows the disabled notice instead of "create a store".
   */
  disabled: boolean;
  /** Null before a store exists, and for a disabled member or store. */
  membership: null | {
    storeId: string;
    storeName: string;
    slug: string;
    storeCode: string;
    isOwner: boolean;
    permissions: PermissionKey[];
  };
}

export const MEMBER_STATUSES = ['Active', 'Disabled'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];

/** `POST /api/admin/members`. No boxes ticked is a valid start (FR-017). */
export const addMemberSchema = z.object({
  email: emailSchema,
  permissions: permissionListSchema,
});

/** `PATCH /api/admin/members/:id`: the boxes, the status, or both. */
export const updateMemberSchema = z
  .object({
    permissions: permissionListSchema.optional(),
    status: z.enum(MEMBER_STATUSES).optional(),
  })
  .refine((input) => input.permissions !== undefined || input.status !== undefined, {
    message: 'nothing_to_change',
  });

export type AddMemberInput = z.infer<typeof addMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

/** One row of `GET /api/admin/members` (contracts/http-api.md § Admin). */
export interface MemberSummary {
  id: string;
  email: string;
  isOwner: boolean;
  status: MemberStatus;
  /** No password yet: the invitation is not accepted (FR-018b). */
  invited: boolean;
  permissions: PermissionKey[];
}
