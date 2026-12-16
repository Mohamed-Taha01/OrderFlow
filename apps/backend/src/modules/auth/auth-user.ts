/** The signed-in person, as `@CurrentUser()` gives it. Never carries the password hash. */
export interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
