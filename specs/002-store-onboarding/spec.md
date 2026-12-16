# Feature Specification: Merchant Sign-up, Store Creation, and Store Access

**Feature Branch**: `002-store-onboarding`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Week 2 of plan.md §18: Auth, merchant signup, store creation, owner membership, permission checkboxes, RLS, subdomain, and the local dev path. Output: a merchant creates a store."

**Source of truth**: plan.md §2 (decisions 5, 8, 13), §4 (users), §5.1–5.2, §10 (permissions), §11.3 (URL), §13.1 (authentication and store creation), §14 (store, user, membership, permission denial log), §15 (BR-10, BR-11), §17 (scenarios 12 and 14), §18 week 2, §24 (E-02, E-05, E-12, E-13).

## User Scenarios & Testing *(mandatory)*

This week's users are the merchant who opens a store, the employees the owner adds, and every
later week, which needs a signed-in person, a current store, and a permission check before it
can offer any operation.

### User Story 1 - A merchant registers and creates a store (Priority: P1)

A new person registers with an email and a password, then fills one form with the store name,
the slug, and a 4-letter store code. The store is created with its defaults (currency `EGP`,
timezone `Africa/Cairo`, Arabic, a zero shipping fee, a low-stock threshold of 3), its default
warehouse, and an active owner membership holding every permission. The person lands in that
store's admin as its owner. No approval step and no seed script are involved.

**Why this priority**: It is the week's output and scenario 14. Every later week starts from a
store that a merchant created through these screens.

**Independent Test**: Register a new account, confirm the email, create a store, and check that the admin opens
for that store with the owner's full access, then try to take the same slug and the same code
with a second account.

**Acceptance Scenarios**:

1. **Given** a visitor with no account, **When** they register with a valid email and password, **Then** an account exists, a confirmation link is sent to that email, and they are told to open it.
2. **Given** a registered person who has not confirmed their email, **When** they try to create a store, **Then** they are refused and offered a new confirmation link.
3. **Given** a registered person, **When** they open the confirmation link, **Then** their email is confirmed and they are asked to create a store.
4. **Given** a signed-in person with a confirmed email and no store, **When** they submit name `Run X`, slug `runx`, and code `RUNX`, **Then** the store, its default warehouse, and their active owner membership with every permission exist together, and they land in the admin of `runx`.
5. **Given** a store creation that fails at any step, **When** the failure happens, **Then** nothing of it remains: no store, no warehouse, no membership.
6. **Given** store `runx` with code `RUNX` exists, **When** a second person submits slug `runx` or code `RUNX`, **Then** the form shows which one is taken, and no store is created.
7. **Given** a new store, **When** it is read, **Then** currency is `EGP`, timezone is `Africa/Cairo`, language is Arabic, shipping fee is 0, low-stock threshold is 3, and the different-reviewer setting is off.
8. **Given** a person who already owns a store, **When** they try to create a second one, **Then** they are refused (one account creates one store in the pilot).
9. **Given** a slug with uppercase letters, spaces, or a leading or trailing dash, or a code that is not 4 letters, **When** the form is submitted, **Then** it is rejected with the reason, before anything is saved.

---

### User Story 2 - Staff sign in, sign out, and reset their password (Priority: P1)

Owners and employees sign in with email and password, reach only the admin of their store, and
sign out. A person who forgot their password can reset it. Admin pages are closed to anyone not
signed in.

**Why this priority**: Without sign-in and protected pages, no store data can be shown safely.

**Independent Test**: Sign in, open an admin page, sign out, and confirm the same page is now
refused. Run a password reset and sign in with the new password.

**Acceptance Scenarios**:

1. **Given** a registered owner, **When** they sign in with the right password, **Then** they land in their store's admin.
2. **Given** a wrong password or an unknown email, **When** someone tries to sign in, **Then** they are refused with one message that does not say which part was wrong.
3. **Given** a signed-in person, **When** they sign out, **Then** admin pages and admin requests are refused until they sign in again.
4. **Given** a person who forgot their password, **When** they request a reset and follow it, **Then** they can sign in with the new password and the old one no longer works.
5. **Given** a visitor who is not signed in, **When** they open an admin page or call an admin request, **Then** they are sent to sign in, and no store data is returned.

---

### User Story 3 - One store can never see or change another store's data (Priority: P1)

Every admin request acts only inside the caller's store. Knowing another store's slug or a
record's identifier does not give access. A second, independent check in the stored data itself
refuses another store's rows even if a request forgot to filter them.

**Why this priority**: Any merchant can register (plan.md §5.1, BR-11). A leak between stores
is the worst failure the platform can have, and it is cheaper to close now than to retrofit.

**Independent Test**: Create two stores with one record each, then as a member of store A
request store B's record by its identifier through the admin and directly against the stored
data under the application's role. Both are refused.

**Acceptance Scenarios**:

1. **Given** members of stores A and B, **When** A's member requests a record of B by its known identifier, **Then** it is refused or reported as not found, and nothing of B is returned.
2. **Given** A's member, **When** they send a request naming B's slug, **Then** they still act only on A, or are refused. The slug never grants access.
3. **Given** the application's database role with the current store set to A, **When** it reads or writes any operational record of B, **Then** the stored data returns nothing of B and refuses the write.
4. **Given** the application's database role with no current store set, **When** it reads an operational record, **Then** nothing is returned.
5. **Given** two requests for different stores handled one after the other, **When** the second runs, **Then** it never sees the first request's store.

---

### User Story 4 - The owner invites employees and ticks their permissions (Priority: P2)

The owner adds an employee by email and ticks the permission boxes from plan.md §10.
Presets for manager, moderator, fulfillment, and shipping fill the boxes, and the owner can
change them before or after saving. The owner can later change an employee's permissions or
disable them. The employee receives one email with a single-use link. The link opens the app, confirms the
employee's email, and asks them to set a password before they enter the store (decision E-12).
Only the owner manages members, and the owner cannot be disabled.

**Why this priority**: The pilot store runs with several employees from week 6 on. The
permission check this story feeds is what every later operation relies on.

**Independent Test**: As owner, add an employee with the moderator preset, untick one box, save,
open the emailed link, set a password, and confirm the employee signs in with exactly those
permissions.

**Acceptance Scenarios**:

1. **Given** the owner, **When** they add an employee by email and pick the moderator preset, **Then** the boxes for that preset are ticked and can be changed before saving.
2. **Given** a saved employee, **When** the owner unticks a permission, **Then** the employee's next request needing that permission is refused.
3. **Given** an employee, **When** they try to add, change, or disable a member, **Then** they are refused, even if they hold every other permission.
4. **Given** the owner, **When** they try to disable themselves or remove their own owner role, **Then** they are refused.
5. **Given** an email that already belongs to a member of this store, **When** the owner adds it again, **Then** it is refused.
6. **Given** a newly added employee, **When** they open the emailed link within 72 hours, **Then** their email is confirmed, they set a password, and they land in the store's admin with the ticked permissions.
7. **Given** an added employee who has not set a password yet, **When** anyone tries to sign in with that email, **Then** they cannot reach the store, and the owner sees the employee as invited.
8. **Given** a link that is expired or already used, **When** it is opened, **Then** it is refused, and the owner can send a new link, which makes every earlier link unusable.
9. **Given** an employee disabled before opening the link, **When** they open it, **Then** it is refused.

---

### User Story 5 - Disabled members and missing permissions are refused every time (Priority: P2)

A disabled member is refused on every request, not only at sign-in, including a request made
with a session that was open before they were disabled. A member who lacks a permission is
refused the action, and the refusal is written to the append-only denial log.

**Why this priority**: Constitution II requires rejection on every request. Staff turnover in a
small store is common, and a stale session must not keep working.

**Independent Test**: Keep an employee signed in, disable them as owner, and confirm their next
request is refused. Ask for an action without its permission and find the denial in the log.

**Acceptance Scenarios**:

1. **Given** a signed-in employee, **When** the owner disables them, **Then** their next request is refused without signing in again.
2. **Given** a disabled employee, **When** they try to sign in, **Then** they cannot reach the store's admin.
3. **Given** an employee without `settings.manage`, **When** they ask to change store settings, **Then** they are refused and a denial row with their user, the store, the permission key, and the time is written.
4. **Given** a denial row, **When** anyone with the application's role tries to change or delete it, **Then** it is refused (it is append-only).
5. **Given** the owner, **When** they make any request in their store, **Then** no permission check refuses them.

---

### User Story 6 - The store is found from its address (Priority: P3)

A store is reached at `{slug}.orderflow.com` in production and at `/s/{slug}` in local
development. The address resolves which store's public identity to show. It is never used to
decide what a signed-in person may do.

**Why this priority**: The storefront arrives in week 4, but the way a store is found from its
address must exist and be tested before it. The local path keeps subdomain setup from
consuming the week.

**Independent Test**: Ask for the public identity of `runx` through both address forms, and ask
for an unknown slug.

**Acceptance Scenarios**:

1. **Given** store `runx`, **When** `runx.orderflow.com` or `/s/runx` is requested, **Then** that store's public identity (name, logo, colors, language) is returned, and nothing private.
2. **Given** no store with slug `nope`, **When** it is requested, **Then** a not-found answer is returned, the same for a disabled store.
3. **Given** a reserved word used by the platform itself, such as `www`, `api`, `admin`, or `app`, **When** a merchant picks it as a slug, **Then** it is refused at store creation.

---

### Edge Cases

- Two people submit the same slug at the same moment: exactly one store is created; the other sees "taken".
- An email registered with different letter case (`Owner@X.com` and `owner@x.com`): treated as the same account.
- A person registers but leaves before creating a store: on next sign-in they are asked to create the store again; no half-made store exists.
- The owner's own membership cannot be disabled, removed, or stripped of any permission.
- An employee added with no ticked boxes: allowed; they can sign in and see only what needs no permission.
- A permission key that is not in plan.md §10: refused when saving a member.
- A signed-in person whose store is disabled: refused like a disabled member.
- A slug or code with Arabic letters or symbols: refused with the allowed pattern shown.
- A request that carries no store, or a store the caller is not a member of: refused before any store data is read.
- An invited email that already has an account on the platform (for example an owner of another store): refused, since one account belongs to one store in the pilot (FR-018).
- A confirmation or invitation link opened twice: the second opening is refused; a signed-in person with a confirmed email simply continues.
- A password-reset request for an email that does not exist: answered the same as for one that exists, so accounts cannot be discovered.

## Requirements *(mandatory)*

### Functional Requirements

**Accounts and sessions**

- **FR-001**: A visitor MUST be able to register with an email and a password. Email is unique across the platform, compared without letter case.
- **FR-002**: Registered people MUST be able to sign in with email and password, and sign out.
- **FR-003**: People MUST be able to reset a forgotten password. The reset answer MUST NOT reveal whether the email is registered.
- **FR-004**: Sign-in failures MUST NOT reveal whether the email or the password was wrong.
- **FR-005**: Every admin page and admin request MUST require a signed-in person. Passwords MUST never be stored or logged in readable form.
- **FR-006**: Registration MUST send a confirmation link to the email. A merchant MUST confirm their email before they can create a store, and MUST be able to ask for a new link (decision E-13).

**Store creation**

- **FR-007**: A signed-in person with a confirmed email and no store MUST be able to create one with a name, a slug, and a 4-letter store code.
- **FR-008**: The slug MUST be lowercase letters and digits with single inner dashes, unique across all stores, and not a reserved platform word. The store code MUST be 4 uppercase letters and unique across all stores.
- **FR-009**: Creating the store MUST happen all at once or not at all: the store with its defaults (FR-010), its one default warehouse, and the creator's active owner membership with every permission. The monthly order counter is not created here.
- **FR-010**: A new store MUST start with currency `EGP`, timezone `Africa/Cairo`, Arabic as the default language, shipping fee 0, low-stock threshold 3, and the different-reviewer setting off.
- **FR-011**: A taken slug or code MUST be reported on the form, field by field, and no store is created.
- **FR-012**: In the pilot, one account MUST create at most one store.
- **FR-013**: After creating the store, the creator MUST land in that store's admin as its owner.

**Members and permissions**

- **FR-014**: The permission keys MUST be exactly those in plan.md §10, defined once and shared by the server and the web app.
- **FR-015**: The owner MUST hold every permission at all times, and MUST NOT be disabled, removed, or have permissions taken away.
- **FR-016**: Only the owner MUST be able to add an employee, send them a new link, change an employee's permissions, or disable or re-enable an employee.
- **FR-017**: The owner MUST be able to fill the permission boxes from four presets (manager, moderator, fulfillment, shipping) and change any box before or after saving. Presets are a starting point, not a stored role.
- **FR-018**: An employee belongs to one store in the pilot, as an owner's account does. An email that already has an account MUST NOT be added as an employee.
- **FR-018a**: Adding an employee MUST send them one email with a single-use link that expires after 72 hours. Opening it MUST confirm their email and require them to set a password before they enter the store. A new link MUST make every earlier link for that employee unusable (decision E-12).
- **FR-018b**: An added employee who has not set a password MUST be shown to the owner as invited, and MUST NOT be able to sign in.
- **FR-018c**: Confirmation, invitation, and reset links MUST be single-use and MUST NOT be accepted after they expire.

**Request checks**

- **FR-019**: Every admin request MUST act only inside the caller's store, decided from their membership. A slug, store identifier, or record identifier sent by the caller MUST NOT widen it.
- **FR-020**: Every admin request MUST be refused when the caller is not signed in, has no active membership in the store, is disabled, or the store is disabled. This check runs on every request, not only at sign-in.
- **FR-021**: A request needing a permission the caller lacks MUST be refused, and the refusal MUST be written to the append-only permission denial log with the store, the user, the permission key, and the time.
- **FR-022**: The stored data MUST itself refuse to return or change another store's operational records for the application's role, as a second defense under FR-019. With no current store set, no operational record is visible.
- **FR-023**: The current store setting MUST last only for the work of one request, so it can never carry over to another request.

**Store address**

- **FR-024**: A store MUST be resolvable from `{slug}.orderflow.com`, and from `/s/{slug}` in local development, returning only its public identity.
- **FR-025**: An unknown or disabled slug MUST answer not found.
- **FR-026**: A slug MUST only identify a store for public display. It MUST NOT authorize any admin action.

**Interface**

- **FR-027**: The registration, sign-in, password-reset, store-creation, and member screens MUST show loading and error states, and work in Arabic (right to left) and English (left to right).
- **FR-028**: Form input MUST be checked on the screen and again on the server with the same rules.

**Tests**

- **FR-029**: Scenario 14 MUST be covered by an automated test that passes this week.
- **FR-030**: Scenario 12 MUST be covered this week by database tests that run as the application's role against a real database, for reads and writes across two stores, and by request tests for the admin with a known foreign identifier.
- **FR-031**: The refusal of disabled members (FR-020) and the denial log (FR-021) MUST each have a passing test.

**Out of scope this week** (arrive with their week in plan.md §18, or after the pilot)

- An invitations product beyond FR-018a (an invitation list, inviting an existing account, invitations to a second store, a custom message), ownership transfer, a second store per account, custom domains, a platform-admin portal, an approval queue, billing (plan.md §5.2).
- Store settings screens beyond creation: identity, logo, colors, shipping fee, threshold, reviewer setting (week 11).
- Catalog, inventory, storefront browsing, and orders (weeks 3–6).
- Advanced session management such as listing and revoking devices (plan.md §10).

### Key Entities *(include if feature involves data)*

All exist since week 1 (plan.md §14, `specs/001-data-model/data-model.md`). This week fills them.

- **User**: a person with an email and a reference to their sign-in identity. One per email.
- **Store**: the tenant, with name, unique slug, unique and permanent store code, and the defaults in FR-010.
- **Warehouse**: the one default warehouse each store gets at creation.
- **Store membership**: a person's place in one store: owner flag, `Active` or `Disabled`, and the set of permission keys.
- **Permission denial log**: append-only record of each refused action.
- **Access link**: a single-use, expiring link sent by email to confirm a merchant's email, to let an invited employee set their first password, or to reset a password.
- **Permission preset**: a named set of boxes (manager, moderator, fulfillment, shipping) used to fill the form. Not stored on the member.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new merchant goes from the registration page to their store's admin in under 5 minutes, including opening the confirmation email, with no help.
- **SC-001a**: An invited employee goes from the email to the store's admin in under 2 minutes.
- **SC-002**: In 20 simultaneous attempts to create stores with the same slug, exactly one store exists afterwards, with exactly one warehouse and one owner membership.
- **SC-003**: 100% of the cross-store attempts in User Story 3 are refused, both through the admin and directly against the stored data under the application's role.
- **SC-004**: A disabled employee's very next request after being disabled is refused, in 100% of attempts.
- **SC-005**: Every refused permission check in the tests leaves exactly one denial row.
- **SC-006**: Every screen added this week renders correctly in both Arabic right-to-left and English left-to-right.
- **SC-007**: Scenario 14 and the scenario 12 tests pass in CI, along with every week-1 test.

## Assumptions

- Sign-in uses email and password only (plan.md §13.1). The sign-in mechanism, including whether a managed provider handles password reset, is chosen in planning. The user record keeps an opaque reference to it (week-1 `auth_ref`).
- This week the product sends three emails: email confirmation, employee invitation, and password reset. Their text is in Arabic and English, following the store's default language for invitations and the screen language for the others.
- Presets, inferred from plan.md §4: **manager** gets every key except `settings.manage` and `members.manage`; **moderator** gets `orders.create_manual`, `orders.confirm`, `orders.deposit`, `orders.cancel`, `customers.read`; **fulfillment** gets `fulfillment.pick`, `fulfillment.pack`; **shipping** gets `shipping.handover`, `shipping.update`, `payments.collect`. Review is never in a preset; the owner ticks it on purpose (decision 5).
- `members.manage` is effectively owner-only (plan.md §10). It stays in the key list for the denial log.
- The admin lives on the main platform address, since registration happens before any store exists. The store subdomain serves the storefront.
- Reserved slugs this week: `www`, `api`, `admin`, `app`, `s`, `static`, `assets`, `mail`. The list can grow.
- Store creation uses the week-1 trigger that adds the default warehouse, so the warehouse comes from the same all-or-nothing step.
- This week only shows the store's public identity through its address. The storefront pages come in week 4.
- The application connects with a login that belongs to the week-1 `orderflow_app` role (decision E-05), and the row-level check is added on top of the week-1 store links (decision E-02).
