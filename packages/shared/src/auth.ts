import { z } from 'zod';

/**
 * Account input shared by the API and the admin forms (contracts/shared.md
 * § Accounts). Messages are codes; each screen's messages.ts translates them.
 */

/** Trimmed and lowercased, so letter case never makes a second account. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'invalid_email' }));

/** OWASP length guidance: 10 to 128 characters, no composition rules. */
export const passwordSchema = z
  .string()
  .min(10, { message: 'password_too_short' })
  .max(128, { message: 'password_too_long' });

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

/** No length rule here: a wrong password gets the same answer whatever it looks like. */
export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: 'required' }).max(1024),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

const tokenSchema = z.string().min(1, { message: 'required' }).max(256);

export const verifyEmailSchema = z.object({ token: tokenSchema });

export const resetPasswordSchema = z.object({
  token: tokenSchema,
  password: passwordSchema,
});

export const acceptInvitationSchema = z.object({
  token: tokenSchema,
  password: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
