import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { webOrigins } from '../../infrastructure/config/web-origins';
import { MembersModule } from '../stores/members.module';
import './auth-user';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailVerificationHandler } from './email-verification.handler';
import { EmailConfirmationMail } from './mail/email-confirmation.mail';
import { PasswordResetMail } from './mail/password-reset.mail';
import { PasswordResetHandler } from './password-reset.handler';
import { throttlerOptions } from '../../common/throttle/throttled.decorator';
import { PrismaAuthenticationStore } from './prisma-authentication.store';
import { UserSessionProvider } from './user-session.provider';

/**
 * Sign-in for the admin (research.md R1, R2): cookie sessions only. No
 * access or refresh tokens, MFA, magic links, OIDC, or passkeys. Sessions
 * and emailed tokens live in PostgreSQL (PrismaAuthenticationStore); the
 * in-memory stores are never allowed.
 *
 * Import it before any other module that registers a guard: its global
 * guard must run first.
 */
export const authenticationModule = AuthenticationModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const production = config.get<string>('NODE_ENV') === 'production';
    const appUrl = config.getOrThrow<string>('APP_URL');
    return {
      session: {
        absoluteTtl: '14d',
        idleTtl: '3d',
        // __Host-sid over HTTPS; plain `sid` only for http:// outside production.
        cookie: { secure: production || appUrl.startsWith('https://') },
        trustedOrigins: webOrigins(
          config.getOrThrow<string>('WEB_ORIGIN'),
          config.get<string>('NODE_ENV'),
        ),
      },
      refreshToken: false,
      // Decision E-13. The page POSTs the token back: mail scanners follow GET links.
      emailVerification: { url: `${appUrl}/verify-email` },
      // FR-003: one hour, single use, ends every session (PasswordResetHandler).
      passwordReset: { url: `${appUrl}/reset-password`, ttl: '1h' },
    };
  },
});

@Module({
  imports: [ThrottlerModule.forRoot(throttlerOptions), MembersModule],
  controllers: [AuthController],
  providers: [
    PrismaAuthenticationStore,
    UserSessionProvider,
    EmailVerificationHandler,
    EmailConfirmationMail,
    PasswordResetHandler,
    PasswordResetMail,
    AuthService,
  ],
  exports: [AuthService],
})
export class AuthModule {}
