import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@orderflow/shared';
import type { TenantService } from '../tenant/tenant.service';
import type { CurrentMember, MemberRequest } from './current-member';
import { PermissionDenialService } from './permission-denial.service';
import { PermissionGuard } from './permission.guard';
import { type PermissionRequirement, REQUIRED_PERMISSION } from './require-permission.decorator';

function setup(
  member: CurrentMember | undefined,
  required: PermissionKey | PermissionRequirement | undefined,
) {
  const requirement: PermissionRequirement | undefined =
    typeof required === 'string' ? { mode: 'all', keys: [required] } : required;
  const create = jest.fn().mockResolvedValue({});
  const withTenant = jest.fn((_storeId: string, fn: (tx: unknown) => unknown) =>
    fn({ permissionDenial: { create } }),
  );
  const tenant = { withTenant } as unknown as TenantService;
  const reflector = new Reflector();
  jest
    .spyOn(reflector, 'getAllAndOverride')
    .mockImplementation((key) => (key === REQUIRED_PERMISSION ? requirement : undefined));
  const request: MemberRequest = { user: { id: 'u1' }, member };
  const context = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return {
    guard: new PermissionGuard(reflector, new PermissionDenialService(tenant)),
    context,
    create,
    withTenant,
  };
}

const employee: CurrentMember = {
  userId: 'u1',
  storeId: 's1',
  membershipId: 'm1',
  isOwner: false,
  permissions: ['orders.confirm'],
};
const owner: CurrentMember = { ...employee, isOwner: true, permissions: [] };

describe('PermissionGuard', () => {
  it('lets a route without a required permission through', async () => {
    const { guard, context, create } = setup(employee, undefined);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it('lets the owner through whatever the key', async () => {
    const { guard, context, create } = setup(owner, 'settings.manage');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it('lets a member with the key through', async () => {
    const { guard, context } = setup(employee, 'orders.confirm');
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('refuses a member without the key and records one denial in their store', async () => {
    const { guard, context, create, withTenant } = setup(employee, 'settings.manage');
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { code: 'permission_denied', fields: { permission: 'settings.manage' } },
      status: 403,
    });
    expect(withTenant).toHaveBeenCalledTimes(1);
    expect(withTenant.mock.calls[0][0]).toBe('s1');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: { storeId: 's1', userId: 'u1', permissionKey: 'settings.manage' },
    });
  });

  it('decides members.manage by isOwner, even if the box were stored', async () => {
    const boxed = { ...employee, permissions: ['members.manage'] as PermissionKey[] };
    const { guard, context, create } = setup(boxed, 'members.manage');
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403 });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('still answers 403 when the denial cannot be written', async () => {
    const { guard, context, create } = setup(employee, 'settings.manage');
    create.mockRejectedValueOnce(new Error('database down'));
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403 });
  });

  describe('several keys (specs/009-fulfillment-close research.md R4)', () => {
    const resolver: CurrentMember = {
      ...employee,
      permissions: ['inventory.resolve_discrepancy', 'fulfillment.review'],
    };

    it('needs every key in "all" mode and logs only the first missing one', async () => {
      const { guard, context, create } = setup(resolver, {
        mode: 'all',
        keys: ['inventory.resolve_discrepancy', 'inventory.adjust', 'orders.cancel'],
      });
      await expect(guard.canActivate(context)).rejects.toMatchObject({
        status: 403,
        response: { fields: { permission: 'inventory.adjust' } },
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({
        data: { storeId: 's1', userId: 'u1', permissionKey: 'inventory.adjust' },
      });
    });

    it('passes in "all" mode when every key is held', async () => {
      const { guard, context, create } = setup(resolver, {
        mode: 'all',
        keys: ['inventory.resolve_discrepancy', 'fulfillment.review'],
      });
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(create).not.toHaveBeenCalled();
    });

    it('passes in "any" mode with one key', async () => {
      const { guard, context, create } = setup(resolver, {
        mode: 'any',
        keys: ['fulfillment.pick', 'fulfillment.review'],
      });
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(create).not.toHaveBeenCalled();
    });

    it('refuses in "any" mode with none, logging the first key', async () => {
      const { guard, context, create } = setup(employee, {
        mode: 'any',
        keys: ['fulfillment.pick', 'fulfillment.review'],
      });
      await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403 });
      expect(create).toHaveBeenCalledWith({
        data: { storeId: 's1', userId: 'u1', permissionKey: 'fulfillment.pick' },
      });
    });

    it('lets the owner through every mode', async () => {
      const { guard, context, create } = setup(owner, { mode: 'all', keys: ['inventory.adjust', 'orders.cancel'] });
      await expect(guard.canActivate(context)).resolves.toBe(true);
      expect(create).not.toHaveBeenCalled();
    });
  });
});
