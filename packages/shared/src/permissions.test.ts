import { describe, expect, it } from 'vitest';
import {
  PERMISSION_KEYS,
  PERMISSION_PRESETS,
  permissionKeySchema,
  permissionListSchema,
} from './permissions';

describe('permission keys', () => {
  it('has exactly the 17 keys of plan.md §10', () => {
    expect(PERMISSION_KEYS).toHaveLength(17);
    expect(new Set(PERMISSION_KEYS).size).toBe(17);
    expect(PERMISSION_KEYS).toContain('fulfillment.review');
    expect(PERMISSION_KEYS).toContain('members.manage');
  });

  it('refuses a key that is not in the list', () => {
    expect(permissionKeySchema.safeParse('orders.delete').success).toBe(false);
  });

  it('a permission list must not repeat a key, and may be empty', () => {
    expect(permissionListSchema.safeParse([]).success).toBe(true);
    expect(
      permissionListSchema.safeParse(['orders.confirm', 'orders.confirm']).success,
    ).toBe(false);
  });
});

describe('presets', () => {
  it('are the four starting points of the member form', () => {
    expect(Object.keys(PERMISSION_PRESETS).sort()).toEqual([
      'fulfillment',
      'manager',
      'moderator',
      'shipping',
    ]);
  });

  it('never pre-tick review, settings, or member management', () => {
    for (const keys of Object.values(PERMISSION_PRESETS)) {
      expect(keys).not.toContain('fulfillment.review');
      expect(keys).not.toContain('settings.manage');
      expect(keys).not.toContain('members.manage');
    }
  });

  it('manager holds every other key', () => {
    expect(PERMISSION_PRESETS.manager).toHaveLength(14);
  });

  it('use only known keys', () => {
    for (const keys of Object.values(PERMISSION_PRESETS)) {
      expect(permissionListSchema.safeParse([...keys]).success).toBe(true);
    }
  });
});
