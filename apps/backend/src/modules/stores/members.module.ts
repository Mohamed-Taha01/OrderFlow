import { Module } from '@nestjs/common';
import { MemberInvitationMail } from './mail/member-invitation.mail';
import { MembersAdminController } from './members.admin.controller';
import { MembersService } from './members.service';

/**
 * A store's members and their invitations (US4). Its own module so the auth
 * module can import MembersService for accepting an invitation, while
 * StoresModule imports the auth module: no cycle.
 */
@Module({
  controllers: [MembersAdminController],
  providers: [MembersService, MemberInvitationMail],
  exports: [MembersService],
})
export class MembersModule {}
