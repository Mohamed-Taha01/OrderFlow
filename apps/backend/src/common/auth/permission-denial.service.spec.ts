import type { TenantService } from '../tenant/tenant.service';
import type { CurrentMember } from './current-member';
import { PermissionDenialService } from './permission-denial.service';

function setup() {
  const create = jest.fn().mockResolvedValue({});
  const withTenant = jest.fn((_storeId: string, fn: (tx: unknown) => unknown) =>
    fn({ permissionDenial: { create } }),
  );
  return {
    service: new PermissionDenialService({ withTenant } as unknown as TenantService),
    create,
  };
}

const employee: CurrentMember = {
  userId: 'u1',
  storeId: 's1',
  membershipId: 'm1',
  isOwner: false,
  permissions: ['catalog.manage'],
};

describe('PermissionDenialService', () => {
  it('lets a member with the key through, writing nothing', async () => {
    const { service, create } = setup();
    await expect(service.require(employee, 'catalog.manage')).resolves.toBeUndefined();
    expect(create).not.toHaveBeenCalled();
  });

  it('records one denial, then refuses with 403 naming the key', async () => {
    const { service, create } = setup();
    await expect(service.require(employee, 'inventory.receive')).rejects.toMatchObject({
      status: 403,
      response: { code: 'permission_denied', fields: { permission: 'inventory.receive' } },
    });
    expect(create).toHaveBeenCalledWith({
      data: { storeId: 's1', userId: 'u1', permissionKey: 'inventory.receive' },
    });
  });

  it('still refuses when the denial cannot be written', async () => {
    const { service, create } = setup();
    create.mockRejectedValueOnce(new Error('database down'));
    await expect(service.require(employee, 'inventory.receive')).rejects.toMatchObject({
      status: 403,
    });
  });
});
