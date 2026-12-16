import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

export const NO_STORE_REQUIRED = 'orderflow:no-store-required';

/**
 * The route works before the caller has a store (register, `GET /auth/me`,
 * creating the store), so ActiveMemberGuard does not look for a membership.
 * Signing in is still required unless the route is also public.
 */
export const NoStoreRequired = () => SetMetadata(NO_STORE_REQUIRED, true);

/** No session and no store: the storefront and the sign-in routes. */
export const PublicRoute = () => applyDecorators(Public(), NoStoreRequired());
