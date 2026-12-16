import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ActiveMemberGuard } from './active-member.guard';
import { PermissionGuard } from './permission.guard';

/**
 * The request checks after sign-in, in order (research.md R6): active member,
 * then permission. APP_GUARD runs them after the
 * authentication module's guard, which is imported first.
 */
@Module({
  providers: [
    { provide: APP_GUARD, useClass: ActiveMemberGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AccessModule {}
