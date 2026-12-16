import { PERMISSION_PRESETS } from '@orderflow/shared';
import { bootApp, newAgent, type TestApp, uniqueEmail } from './support/app';
import { employeeOf, ownerWithStore, PASSWORD, register, tokenFrom } from './support/accounts';
import { PermissionProbeModule } from './support/permission-probe.module';

/**
 * User stories 4 and 5: the owner adds employees with permission boxes
 * (E-12, FR-015 to FR-018c), and disabled members and missing permissions
 * are refused on every request (FR-020, FR-021, SC-004, SC-005).
 */
describe('Members and invitations (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp({ extraModules: [PermissionProbeModule] });
  });

  afterAll(async () => {
    await t.close();
  });

  const moderatorMinusOne = PERMISSION_PRESETS.moderator.filter((key) => key !== 'orders.cancel');

  describe('US4: invitations', () => {
    it('invites, lists as invited, and the accepted employee has exactly the saved boxes', async () => {
      const owner = await ownerWithStore(t);
      const email = uniqueEmail('Staff').toLowerCase();

      const added = await owner.agent
        .post('/api/admin/members')
        .send({ email, permissions: moderatorMinusOne })
        .expect(201);
      expect(added.body).toEqual({
        id: expect.any(String),
        email,
        isOwner: false,
        status: 'Active',
        invited: true,
        permissions: moderatorMinusOne,
      });
      const mails = t.mail.filter({ to: email });
      expect(mails).toHaveLength(1);
      expect(mails[0].html).toContain(owner.store.name);

      const listed = await owner.agent.get('/api/admin/members').expect(200);
      expect(listed.body.map((m: { email: string; invited: boolean; isOwner: boolean }) => [m.email, m.isOwner, m.invited])).toEqual([
        [owner.email, true, false],
        [email, false, true],
      ]);

      // FR-018b: no sign-in before the password is set.
      await newAgent(t).post('/api/auth/sign-in').send({ email, password: PASSWORD }).expect(401);

      const token = tokenFrom(t.mail, email, '/accept-invitation');
      const employee = newAgent(t);
      const accepted = await employee
        .post('/api/auth/invitations/accept')
        .send({ token, password: PASSWORD })
        .expect(200);
      expect(accepted.body.user).toEqual({ id: expect.any(String), email, emailVerified: true });
      expect(accepted.body.membership).toMatchObject({
        storeId: owner.storeId,
        isOwner: false,
        permissions: moderatorMinusOne,
      });

      const me = await employee.get('/api/auth/me').expect(200);
      expect(me.body.membership.permissions).toEqual(moderatorMinusOne);

      // The link works once.
      const again = await newAgent(t)
        .post('/api/auth/invitations/accept')
        .send({ token, password: 'another-password-here' })
        .expect(400);
      expect(again.body.code).toBe('link_invalid');

      const after = await owner.agent.get('/api/admin/members').expect(200);
      expect(after.body.find((m: { email: string }) => m.email === email).invited).toBe(false);
    });

    it('a new link revokes the first', async () => {
      const owner = await ownerWithStore(t);
      const email = uniqueEmail('staff');
      const added = await owner.agent.post('/api/admin/members').send({ email, permissions: [] }).expect(201);
      const first = tokenFrom(t.mail, email, '/accept-invitation');

      await owner.agent.post(`/api/admin/members/${added.body.id}/invitation`).expect(204);
      const second = tokenFrom(t.mail, email, '/accept-invitation');
      expect(second).not.toBe(first);

      await newAgent(t)
        .post('/api/auth/invitations/accept')
        .send({ token: first, password: PASSWORD })
        .expect(400);
      await newAgent(t)
        .post('/api/auth/invitations/accept')
        .send({ token: second, password: PASSWORD })
        .expect(200);

      const resent = await owner.agent.post(`/api/admin/members/${added.body.id}/invitation`).expect(409);
      expect(resent.body.code).toBe('already_accepted');
    });

    it('an expired link (73 h later) is refused', async () => {
      const owner = await ownerWithStore(t);
      const email = uniqueEmail('staff');
      const added = await owner.agent.post('/api/admin/members').send({ email, permissions: [] }).expect(201);
      const token = tokenFrom(t.mail, email, '/accept-invitation');
      // Move the link's clock: it was sent 73 hours ago.
      await t.db.query(
        `UPDATE member_invitations SET expires_at = now() - interval '1 hour' WHERE membership_id = $1`,
        [added.body.id],
      );

      const response = await newAgent(t)
        .post('/api/auth/invitations/accept')
        .send({ token, password: PASSWORD })
        .expect(400);
      expect(response.body.code).toBe('link_invalid');
    });

    it('refuses an email that already has an account (FR-018)', async () => {
      const owner = await ownerWithStore(t);
      const other = await register(t);
      const response = await owner.agent
        .post('/api/admin/members')
        .send({ email: other.email.toUpperCase(), permissions: [] })
        .expect(409);
      expect(response.body.code).toBe('email_taken');
      expect(t.mail.filter({ to: other.email }).some((m) => m.html?.includes('accept-invitation'))).toBe(false);
    });

    it('never changes the owner (FR-015)', async () => {
      const owner = await ownerWithStore(t);
      const { body } = await owner.agent.get('/api/admin/members').expect(200);
      const ownerRow = body.find((m: { isOwner: boolean }) => m.isOwner);

      for (const change of [{ status: 'Disabled' }, { permissions: [] }]) {
        const response = await owner.agent.patch(`/api/admin/members/${ownerRow.id}`).send(change).expect(409);
        expect(response.body.code).toBe('owner_locked');
      }
    });

    it('an employee disabled before opening the link cannot accept it, and no password is set', async () => {
      const owner = await ownerWithStore(t);
      const email = uniqueEmail('staff');
      const added = await owner.agent.post('/api/admin/members').send({ email, permissions: [] }).expect(201);
      const token = tokenFrom(t.mail, email, '/accept-invitation');
      await owner.agent.patch(`/api/admin/members/${added.body.id}`).send({ status: 'Disabled' }).expect(200);

      const response = await newAgent(t)
        .post('/api/auth/invitations/accept')
        .send({ token, password: PASSWORD })
        .expect(400);
      expect(response.body.code).toBe('link_invalid');
      const { rows } = await t.db.query('SELECT password_hash FROM users WHERE email = $1', [email]);
      expect(rows[0].password_hash).toBeNull();
    });

    it('an employee added with no boxes signs in with no permissions', async () => {
      const owner = await ownerWithStore(t);
      const employee = await employeeOf(t, owner, []);
      const me = await employee.agent.get('/api/auth/me').expect(200);
      expect(me.body.membership).toMatchObject({ isOwner: false, permissions: [] });

      const signedIn = await newAgent(t)
        .post('/api/auth/sign-in')
        .send({ email: employee.email, password: PASSWORD })
        .expect(200);
      expect(signedIn.body.membership.permissions).toEqual([]);
    });

    it('the owner changes the boxes, and the employee sees them on the next request', async () => {
      const owner = await ownerWithStore(t);
      const employee = await employeeOf(t, owner, ['orders.confirm']);
      const updated = await owner.agent
        .patch(`/api/admin/members/${employee.membershipId}`)
        .send({ permissions: ['fulfillment.pick', 'fulfillment.pack'] })
        .expect(200);
      expect(updated.body.permissions).toEqual(['fulfillment.pick', 'fulfillment.pack']);
      const me = await employee.agent.get('/api/auth/me').expect(200);
      expect(me.body.membership.permissions).toEqual(['fulfillment.pick', 'fulfillment.pack']);
    });
  });

  describe('US5: refused every time', () => {
    async function denials(userId: string, key: string): Promise<{ store_id: string; created_at: Date }[]> {
      const { rows } = await t.db.query(
        'SELECT store_id, created_at FROM permission_denials WHERE user_id = $1 AND permission_key = $2',
        [userId, key],
      );
      return rows;
    }

    it('a signed-in employee disabled by the owner is refused on the next request (SC-004)', async () => {
      const owner = await ownerWithStore(t);
      const employee = await employeeOf(t, owner, ['orders.confirm']);
      await employee.agent.get('/api/admin/permission-probe').expect(403); // signed in and working

      await owner.agent
        .patch(`/api/admin/members/${employee.membershipId}`)
        .send({ status: 'Disabled' })
        .expect(200);

      const me = await employee.agent.get('/api/auth/me').expect(200);
      expect(me.body.membership).toBeNull();
      expect(me.body.disabled).toBe(true);
      const admin = await employee.agent.get('/api/admin/members').expect(403);
      expect(admin.body.code).toBe('member_disabled');

      // Signing in again reaches no admin either.
      const again = newAgent(t);
      const signedIn = await again
        .post('/api/auth/sign-in')
        .send({ email: employee.email, password: PASSWORD })
        .expect(200);
      expect(signedIn.body.membership).toBeNull();
      const probe = await again.get('/api/admin/permission-probe').expect(403);
      expect(probe.body.code).toBe('member_disabled');

      // Re-enabled, they are back.
      await owner.agent
        .patch(`/api/admin/members/${employee.membershipId}`)
        .send({ status: 'Active' })
        .expect(200);
      const back = await employee.agent.get('/api/auth/me').expect(200);
      expect(back.body.membership.storeId).toBe(owner.storeId);
    });

    it('a missing permission gets 403 and exactly one denial row (SC-005)', async () => {
      const owner = await ownerWithStore(t);
      const employee = await employeeOf(t, owner, PERMISSION_PRESETS.manager);
      const before = Date.now();

      const response = await employee.agent.get('/api/admin/permission-probe').expect(403);
      expect(response.body).toEqual({
        code: 'permission_denied',
        message: 'Missing permission settings.manage.',
        fields: { permission: 'settings.manage' },
      });

      const rows = await denials(employee.userId, 'settings.manage');
      expect(rows).toHaveLength(1);
      expect(rows[0].store_id).toBe(owner.storeId);
      expect(rows[0].created_at.getTime()).toBeGreaterThanOrEqual(before - 1000);
    });

    it('an employee calling the members list gets 403 and a members.manage denial', async () => {
      const owner = await ownerWithStore(t);
      const employee = await employeeOf(t, owner, PERMISSION_PRESETS.manager);
      const response = await employee.agent.get('/api/admin/members').expect(403);
      expect(response.body.code).toBe('permission_denied');
      expect(await denials(employee.userId, 'members.manage')).toHaveLength(1);
    });

    it('the owner passes every check', async () => {
      const owner = await ownerWithStore(t);
      await owner.agent.get('/api/admin/permission-probe').expect(200);
      await owner.agent.get('/api/admin/members').expect(200);
      expect(await denials(owner.userId, 'settings.manage')).toHaveLength(0);
    });
  });
});
