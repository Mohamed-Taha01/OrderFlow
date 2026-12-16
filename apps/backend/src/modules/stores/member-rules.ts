import { PERMISSION_KEYS, type MemberStatus, type PermissionKey } from '@orderflow/shared';

/** Why a member change is refused (FR-015, FR-016). Null when it is allowed. */
export type MemberRuleError = 'owner_only' | 'owner_locked' | 'invalid_permissions';

interface Actor {
  isOwner: boolean;
}

interface Target {
  isOwner: boolean;
}

export interface MemberChange {
  permissions?: readonly string[];
  status?: MemberStatus;
}

const KEYS = new Set<string>(PERMISSION_KEYS);

/** A set of known keys, each once. Empty is a valid set. */
export function isPermissionSet(keys: readonly string[]): keys is readonly PermissionKey[] {
  return keys.every((key) => KEYS.has(key)) && new Set(keys).size === keys.length;
}

/** FR-016: only the owner adds employees, with a valid set of boxes. */
export function checkAddMember(actor: Actor, permissions: readonly string[]): MemberRuleError | null {
  if (!actor.isOwner) return 'owner_only';
  if (!isPermissionSet(permissions)) return 'invalid_permissions';
  return null;
}

/**
 * FR-015, FR-016: only the owner changes a member, and nobody changes the
 * owner: not their boxes, not their status. An employee is refused before
 * the target is even considered, so they cannot learn who the owner is.
 */
export function checkMemberChange(
  actor: Actor,
  target: Target,
  change: MemberChange,
): MemberRuleError | null {
  if (!actor.isOwner) return 'owner_only';
  if (target.isOwner) return 'owner_locked';
  if (change.permissions && !isPermissionSet(change.permissions)) return 'invalid_permissions';
  return null;
}

/** FR-018a: a new link only for an employee who has not set a password yet. */
export function checkResendInvitation(
  actor: Actor,
  target: Target & { invited: boolean },
): MemberRuleError | 'already_accepted' | null {
  if (!actor.isOwner) return 'owner_only';
  if (target.isOwner) return 'owner_locked';
  if (!target.invited) return 'already_accepted';
  return null;
}
