import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import {
  type AcceptInvitationInput,
  acceptInvitationSchema,
  type ForgotPasswordInput,
  forgotPasswordSchema,
  type Me,
  type RegisterInput,
  registerSchema,
  type ResetPasswordInput,
  resetPasswordSchema,
  type SignInInput,
  signInSchema,
  verifyEmailSchema,
} from '@orderflow/shared';
import { NoStoreRequired, PublicRoute } from '../../common/auth/no-store-required.decorator';
import type { AuthUser } from './auth-user';
import { AuthService } from './auth.service';
import { Throttled } from '../../common/throttle/throttled.decorator';

/** `/api/auth/*`: accounts and sessions, before and outside any store (contracts/http-api.md § Auth). */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @PublicRoute()
  @Throttled()
  @Post('register')
  register(@Body({ schema: registerSchema }) input: RegisterInput): Promise<Me> {
    return this.auth.register(input);
  }

  @PublicRoute()
  @Post('email/verify')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body({ schema: verifyEmailSchema }) input: { token: string }): Promise<void> {
    await this.auth.verifyEmail(input.token);
  }

  @PublicRoute()
  @Throttled({ byEmail: true })
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  signIn(@Body({ schema: signInSchema }) input: SignInInput): Promise<Me> {
    return this.auth.signIn(input);
  }

  /** A disabled member can still sign out, so no store is required. */
  @NoStoreRequired()
  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOut(): Promise<void> {
    await this.auth.signOut();
  }

  @PublicRoute()
  @Throttled()
  @Post('password/forgot')
  @HttpCode(HttpStatus.ACCEPTED)
  forgotPassword(@Body({ schema: forgotPasswordSchema }) input: ForgotPasswordInput): void {
    this.auth.forgotPassword(input.email);
  }

  @PublicRoute()
  @Post('password/reset')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body({ schema: resetPasswordSchema }) input: ResetPasswordInput): Promise<void> {
    await this.auth.resetPassword(input);
  }

  @PublicRoute()
  @Throttled()
  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  acceptInvitation(
    @Body({ schema: acceptInvitationSchema }) input: AcceptInvitationInput,
  ): Promise<Me> {
    return this.auth.acceptInvitation(input);
  }

  @NoStoreRequired()
  @Throttled()
  @Post('email/resend')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resend(@CurrentUser() user: AuthUser): Promise<void> {
    await this.auth.resendConfirmation(user);
  }

  @NoStoreRequired()
  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<Me> {
    return this.auth.me(user);
  }
}
