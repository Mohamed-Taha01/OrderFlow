import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { PermissionKey } from '@orderflow/shared';
import * as Sentry from '@sentry/nestjs';
import { ApiError } from '../errors/api-error';
import { TenantService } from '../tenant/tenant.service';
import type { CurrentMember } from './current-member';
import { hasPermission } from './permission';

/**
 * The one path to the append-only permission denial log (constitution IV,
 * FR-029). PermissionGuard uses it for the route's permission; a service uses
 * it for a second permission one request may need, such as opening stock on
 * product creation (specs/003-product-catalog/research.md R11).
 */
@Injectable()
export class PermissionDenialService {
  private readonly logger = new Logger(PermissionDenialService.name);

  constructor(private readonly tenant: TenantService) {}

  /**
   * Writes one denial row in its own committed transaction, so the refusal is
   * on record though the request fails. A failed write is reported, never
   * turned into a different answer.
   */
  async record(member: CurrentMember, key: PermissionKey): Promise<void> {
    try {
      await this.tenant.withTenant(member.storeId, (tx) =>
        tx.permissionDenial.create({
          data: { storeId: member.storeId, userId: member.userId, permissionKey: key },
        }),
      );
    } catch (error) {
      this.logger.error('A permission denial could not be recorded.');
      Sentry.captureException(error);
    }
  }

  /** Refuses with 403 `permission_denied`, after recording it, unless `member` holds `key`. */
  async require(member: CurrentMember, key: PermissionKey): Promise<void> {
    if (hasPermission(member, key)) return;
    await this.record(member, key);
    throw deniedError(key);
  }
}

export function deniedError(key: PermissionKey): ApiError {
  return new ApiError(HttpStatus.FORBIDDEN, 'permission_denied', `Missing permission ${key}.`, {
    permission: key,
  });
}
