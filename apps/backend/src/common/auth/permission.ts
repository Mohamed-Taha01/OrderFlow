import type { PermissionKey } from '@orderflow/shared';
import type { CurrentMember } from './current-member';

/** True when `member` holds `key`. `members.manage` belongs to the owner alone (plan.md §10). */
export function hasPermission(member: CurrentMember, key: PermissionKey): boolean {
  if (member.isOwner) return true;
  if (key === 'members.manage') return false;
  return member.permissions.includes(key);
}
