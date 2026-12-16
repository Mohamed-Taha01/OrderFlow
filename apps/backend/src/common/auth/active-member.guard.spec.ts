import { HttpStatus, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantService } from '../tenant/tenant.service';
import { ActiveMemberGuard } from './active-member.guard';
import type { MemberRequest } from './current-member';
import { NO_STORE_REQUIRED } from './no-store-required.decorator';

type Row = {
  id: string;
  storeId: string;
  isOwner: boolean;
  status: 'Active' | 'Disabled';
  permissions: string[];
  store: { status: 'Active' | 'Disabled' };
} | null;

function setup(row: Row, noStore = false) {
  const findUnique = jest.fn().mockResolvedValue(row);
  const withUser = jest.fn((_userId: string, fn: (tx: unknown) => unknown) =>
      fn({ storeMembership: { findUnique } }),
  );
  const tenant = { withUser } as unknown as TenantService;
  const reflector = new Reflector();
  jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
    key === NO_STORE_REQUIRED ? noStore : undefined,
  );
  const request: MemberRequest = { user: { id: 'u1' } };
  const context = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard: new ActiveMemberGuard(reflector, tenant), context, request, withUser };
}

const active: NonNullable<Row> = {
  id: 'm1',
  storeId: 's1',
  isOwner: false,
  status: 'Active',
  permissions: ['orders.confirm'],
  store: { status: 'Active' },
};

async function statusOf(promise: Promise<unknown>): Promise<number | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { getStatus(): number }).getStatus();
  }
}

describe('ActiveMemberGuard', () => {
  it('attaches the member of an active store', async () => {
    const { guard, context, request } = setup(active);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.member).toEqual({
      userId: 'u1',
      storeId: 's1',
      membershipId: 'm1',
      isOwner: false,
      permissions: ['orders.confirm'],
    });
  });

  it.each([
    ['no membership', null],
    ['a disabled member', { ...active, status: 'Disabled' as const }],
    ['a disabled store', { ...active, store: { status: 'Disabled' as const } }],
  ])('refuses %s with 403', async (_name, row) => {
    const { guard, context, request } = setup(row);
    expect(await statusOf(guard.canActivate(context))).toBe(HttpStatus.FORBIDDEN);
    expect(request.member).toBeUndefined();
  });

  it('skips routes that need no store, without reading the database', async () => {
    const { guard, context, withUser } = setup(null, true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(withUser).not.toHaveBeenCalled();
  });

  it('refuses a request without a user on a store route', async () => {
    const { guard, context, request } = setup(active);
    request.user = null;
    expect(await statusOf(guard.canActivate(context))).toBe(HttpStatus.UNAUTHORIZED);
  });
});
