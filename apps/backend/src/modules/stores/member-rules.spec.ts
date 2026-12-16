import { PERMISSION_KEYS } from '@orderflow/shared';
import {
  checkAddMember,
  checkMemberChange,
  checkResendInvitation,
  isPermissionSet,
} from './member-rules';

const owner = { isOwner: true };
const employee = { isOwner: false };

describe('member rules', () => {
  describe('isPermissionSet', () => {
    it('accepts the empty set, a subset, and all 17 keys', () => {
      expect(isPermissionSet([])).toBe(true);
      expect(isPermissionSet(['orders.confirm', 'fulfillment.pick'])).toBe(true);
      expect(isPermissionSet(PERMISSION_KEYS)).toBe(true);
    });

    it('refuses an unknown key and a repeated one', () => {
      expect(isPermissionSet(['orders.delete'])).toBe(false);
      expect(isPermissionSet(['orders.confirm', 'orders.confirm'])).toBe(false);
    });
  });

  describe('adding', () => {
    it('lets the owner add with any valid set', () => {
      expect(checkAddMember(owner, [])).toBeNull();
      expect(checkAddMember(owner, ['orders.confirm'])).toBeNull();
    });

    it('refuses an employee, and an invalid set', () => {
      expect(checkAddMember(employee, [])).toBe('owner_only');
      expect(checkAddMember(owner, ['orders.confirm', 'orders.confirm'])).toBe('invalid_permissions');
    });
  });

  describe('changing', () => {
    it('lets the owner change an employee', () => {
      expect(checkMemberChange(owner, employee, { permissions: [] })).toBeNull();
      expect(checkMemberChange(owner, employee, { status: 'Disabled' })).toBeNull();
    });

    it('never lets anyone disable the owner or change their boxes', () => {
      expect(checkMemberChange(owner, owner, { status: 'Disabled' })).toBe('owner_locked');
      expect(checkMemberChange(owner, owner, { permissions: [] })).toBe('owner_locked');
    });

    it('refuses an employee, whoever the target is', () => {
      expect(checkMemberChange(employee, owner, { status: 'Disabled' })).toBe('owner_only');
      expect(checkMemberChange(employee, employee, { permissions: [] })).toBe('owner_only');
    });

    it('refuses an invalid set', () => {
      expect(checkMemberChange(owner, employee, { permissions: ['nope'] })).toBe('invalid_permissions');
    });
  });

  describe('resending the invitation', () => {
    it('is for an employee who has not accepted yet', () => {
      expect(checkResendInvitation(owner, { isOwner: false, invited: true })).toBeNull();
      expect(checkResendInvitation(owner, { isOwner: false, invited: false })).toBe('already_accepted');
      expect(checkResendInvitation(owner, { isOwner: true, invited: false })).toBe('owner_locked');
      expect(checkResendInvitation(employee, { isOwner: false, invited: true })).toBe('owner_only');
    });
  });
});
