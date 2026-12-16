import { describe, expect, it } from 'vitest';
import { addMemberSchema, updateMemberSchema } from './members';

describe('addMemberSchema', () => {
  it('normalizes the email and accepts no permissions', () => {
    expect(addMemberSchema.parse({ email: ' Staff@Example.COM ', permissions: [] })).toEqual({
      email: 'staff@example.com',
      permissions: [],
    });
  });

  it('refuses an unknown or repeated key', () => {
    expect(
      addMemberSchema.safeParse({ email: 'a@b.co', permissions: ['orders.delete'] }).success,
    ).toBe(false);
    const repeated = addMemberSchema.safeParse({
      email: 'a@b.co',
      permissions: ['orders.confirm', 'orders.confirm'],
    });
    expect(repeated.error?.issues[0].message).toBe('duplicate_permission');
  });
});

describe('updateMemberSchema', () => {
  it('takes the boxes, the status, or both', () => {
    expect(updateMemberSchema.safeParse({ permissions: [] }).success).toBe(true);
    expect(updateMemberSchema.safeParse({ status: 'Disabled' }).success).toBe(true);
    expect(
      updateMemberSchema.safeParse({ permissions: ['orders.confirm'], status: 'Active' }).success,
    ).toBe(true);
  });

  it('refuses an empty change and an unknown status', () => {
    expect(updateMemberSchema.safeParse({}).error?.issues[0].message).toBe('nothing_to_change');
    expect(updateMemberSchema.safeParse({ status: 'Invited' }).success).toBe(false);
  });
});
