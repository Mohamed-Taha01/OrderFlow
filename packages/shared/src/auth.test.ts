import { describe, expect, it } from 'vitest';
import {
  acceptInvitationSchema,
  emailSchema,
  passwordSchema,
  registerSchema,
  signInSchema,
} from './auth';

describe('emailSchema', () => {
  it('trims and lowercases, so case never makes a second account', () => {
    expect(emailSchema.parse('  Owner@Example.COM ')).toBe('owner@example.com');
  });

  it('refuses something that is not an address', () => {
    expect(emailSchema.safeParse('owner').success).toBe(false);
    expect(emailSchema.safeParse('').success).toBe(false);
  });
});

describe('passwordSchema', () => {
  it('accepts 10 to 128 characters, with no composition rules', () => {
    expect(passwordSchema.safeParse('a'.repeat(10)).success).toBe(true);
    expect(passwordSchema.safeParse('a'.repeat(128)).success).toBe(true);
    expect(passwordSchema.safeParse('كلمة سر طويلة').success).toBe(true);
  });

  it('refuses shorter or longer passwords with a code the screens translate', () => {
    const short = passwordSchema.safeParse('a'.repeat(9));
    expect(short.success).toBe(false);
    expect(short.error?.issues[0].message).toBe('password_too_short');
    const long = passwordSchema.safeParse('a'.repeat(129));
    expect(long.error?.issues[0].message).toBe('password_too_long');
  });
});

describe('form schemas', () => {
  it('register normalizes the email and checks the password', () => {
    expect(
      registerSchema.parse({ email: 'A@B.co', password: 'long enough!' }),
    ).toEqual({ email: 'a@b.co', password: 'long enough!' });
    expect(
      registerSchema.safeParse({ email: 'a@b.co', password: 'short' }).success,
    ).toBe(false);
  });

  it('sign-in does not apply the length rule, so an old password still gets a plain "wrong" answer', () => {
    expect(signInSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(signInSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });

  it('accepting an invitation needs the token and a valid new password', () => {
    expect(
      acceptInvitationSchema.safeParse({ token: 'abc', password: 'long enough!' }).success,
    ).toBe(true);
    expect(
      acceptInvitationSchema.safeParse({ token: '', password: 'long enough!' }).success,
    ).toBe(false);
  });
});
