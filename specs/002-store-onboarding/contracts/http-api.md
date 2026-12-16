# Contract: HTTP API (week 2)

All paths are under `/api`. Bodies are JSON, and request schemas come from `@orderflow/shared`
([shared.md](./shared.md)).

**Errors** use one shape: `{ code: string, message: string, fields?: Record<string, string> }`.

| Status | Meaning |
|---|---|
| 400 | Input that fails the shared schema. `fields` gives the paths |
| 401 | Not signed in |
| 403 | Signed in but refused: email not verified, no membership, disabled, or a missing permission |
| 404 | Not found, **including a record of another store** |
| 409 | Conflict, such as a slug or store code that is taken |
| 429 | Rate limit (research.md R10) |

**Session**: the `__Host-sid` cookie, HttpOnly. In development, over plain HTTP, it is `sid`.
Every state-changing request carries the CSRF token that `app.enableCsrfProtection()` sets up.

## Auth: `/api/auth` (no store needed)

| Method and path | Access | Body | Success | Notes |
|---|---|---|---|---|
| `POST /auth/register` | public, throttled | `{ email, password }` | 201 `Me` | Signs in and sends the confirmation mail. An email already in use: 409 `email_taken` |
| `POST /auth/email/verify` | public | `{ token }` | 204 | Single-use, 24 h. Invalid or expired: 400 `link_invalid` |
| `POST /auth/email/resend` | signed in, unverified | — | 204 | Throttled |
| `POST /auth/sign-in` | public, throttled | `{ email, password }` | 200 `Me` | Wrong email or password: 401 `invalid_credentials`, the same message for both (FR-004). An invited user with no password: the same 401 |
| `POST /auth/sign-out` | signed in | — | 204 | Ends this session |
| `POST /auth/password/forgot` | public, throttled | `{ email }` | 202 | The same answer whether or not the email exists (FR-003) |
| `POST /auth/password/reset` | public | `{ token, password }` | 204 | Single-use, 1 h. Ends every session of the user |
| `POST /auth/invitations/accept` | public | `{ token, password }` | 200 `Me` | Single-use, 72 h, not revoked, member and store active. Sets the password, verifies the email, and signs in. Otherwise 400 `link_invalid` |
| `GET /auth/me` | signed in | — | 200 `Me` | Used by the admin to route: verify email, create store, or open the admin |

```ts
type Me = {
  user: { id: string; email: string; emailVerified: boolean };
  /** True when the account has a membership but it or its store is disabled (added in implementation, T064). */
  disabled: boolean;
  membership: null | {
    storeId: string; storeName: string; slug: string; storeCode: string;
    isOwner: boolean; permissions: PermissionKey[];
  };
};
```

A disabled member or a disabled store gets `membership: null`, and any `/api/admin/*` request
from them gets 403 `member_disabled`.

## Admin: `/api/admin` (signed in, active member, per-route permission)

| Method and path | Guard | Body | Success | Errors |
|---|---|---|---|---|
| `POST /admin/stores` | signed in, **verified email**, **no membership** (`@NoStoreRequired`) | `{ name, slug, storeCode }` | 201 `Me` | 409 `fields.slug = taken` or `fields.storeCode = taken`; 403 `email_unverified`; 409 `already_has_store` |
| `GET /admin/members` | owner | — | 200 `MemberSummary[]` | 403 + denial row (`members.manage`) |
| `POST /admin/members` | owner | `{ email, permissions }` | 201 `MemberSummary` | 409 `email_taken` (an account exists, FR-018) |
| `PATCH /admin/members/:id` | owner | `{ permissions?, status? }` | 200 `MemberSummary` | 404 for an id of another store; 409 `owner_locked` when the target is the owner |
| `POST /admin/members/:id/invitation` | owner | — | 204 | 409 `already_accepted` |

```ts
type MemberSummary = {
  id: string; email: string; isOwner: boolean;
  status: 'Active' | 'Disabled'; invited: boolean; // invited = no password yet
  permissions: PermissionKey[];
};
```

Every admin route not marked `@NoStoreRequired` runs inside `withTenant(member.storeId)`. No
admin path or body carries a store id or a slug (FR-019).

## Public: `/api/public` (no session)

| Method and path | Success | Errors |
|---|---|---|
| `GET /public/stores/:slug` | 200 `PublicStore` | 404 for an unknown or disabled store |

```ts
type PublicStore = {
  name: string; slug: string; logoUrl: string | null;
  primaryColor: string | null; defaultLanguage: 'ar' | 'en';
};
```

No private field (code, fee, settings, members) is returned.
