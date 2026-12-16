import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  type AddMemberInput,
  addMemberSchema,
  type MemberSummary,
  type UpdateMemberInput,
  updateMemberSchema,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { MembersService } from './members.service';

/**
 * `/api/admin/members`: the owner's team (contracts/http-api.md § Admin).
 * `members.manage` is the owner's alone; anyone else gets 403 and a denial row.
 */
@Controller('admin/members')
@RequirePermission('members.manage')
export class MembersAdminController {
  constructor(private readonly members: MembersService) {}

  @Get()
  list(@Member() member: CurrentMember): Promise<MemberSummary[]> {
    return this.members.list(member);
  }

  @Post()
  add(
    @Member() member: CurrentMember,
    @Body({ schema: addMemberSchema }) input: AddMemberInput,
  ): Promise<MemberSummary> {
    return this.members.add(member, input);
  }

  @Patch(':id')
  update(
    @Member() member: CurrentMember,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND })) id: string,
    @Body({ schema: updateMemberSchema }) input: UpdateMemberInput,
  ): Promise<MemberSummary> {
    return this.members.update(member, id, input);
  }

  @Post(':id/invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resend(
    @Member() member: CurrentMember,
    @Param('id', new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND })) id: string,
  ): Promise<void> {
    await this.members.resendInvitation(member, id);
  }
}
