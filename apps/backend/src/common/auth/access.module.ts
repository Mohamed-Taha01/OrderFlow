import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ActiveMemberGuard } from './active-member.guard';
import { PermissionDenialService } from './permission-denial.service';
import { PermissionGuard } from './permission.guard';

/**
 * The request checks after sign-in, in order (research.md R6): active member,
 * then permission. APP_GUARD runs them after the
 * authentication module's guard, which is imported first. Global, so a
 * service can record a denial for a second permission (PermissionDenialService).
 */
@Global()
@Module({
  providers: [
    PermissionDenialService,
    { provide: APP_GUARD, useClass: ActiveMemberGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [PermissionDenialService],
})
export class AccessModule {}
