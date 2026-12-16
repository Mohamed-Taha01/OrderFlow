import { bootApp, newAgent, type TestApp, uniqueEmail } from './support/app';
import { PASSWORD, register, registerVerified, tokenFrom } from './support/accounts';

/** User story 2: sign in, sign out, and reset a forgotten password (FR-002 to FR-005). */
describe('Sign-in, sign-out and password reset (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  /** Waits for the reset mail, which `request()` sends after answering. */
  async function resetToken(email: string): Promise<string> {
    for (let i = 0; i < 50; i += 1) {
      if (t.mail.filter({ to: email }).some((m) => m.html?.includes('/reset-password'))) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return tokenFrom(t.mail, email, '/reset-password');
  }

  it('signs in, also with the email in another letter case', async () => {
    const account = await registerVerified(t);

    const browser = newAgent(t);
    const signedIn = await browser
      .post('/api/auth/sign-in')
      .send({ email: account.email.toUpperCase(), password: PASSWORD })
      .expect(200);
    expect(signedIn.body.user).toEqual({
      id: account.userId,
      email: account.email,
      emailVerified: true,
    });
    expect(signedIn.headers['set-cookie']?.[0]).toMatch(/HttpOnly/i);

    const me = await browser.get('/api/auth/me').expect(200);
    expect(me.body.user.id).toBe(account.userId);
  });

  it('answers a wrong password and an unknown email identically (FR-004)', async () => {
    const account = await register(t);

    const wrong = await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email: account.email, password: 'not-the-password' })
      .expect(401);
    const unknown = await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email: uniqueEmail('nobody'), password: 'not-the-password' })
      .expect(401);

    expect(wrong.body).toEqual({
      code: 'invalid_credentials',
      message: 'The email or password is wrong.',
    });
    expect(unknown.body).toEqual(wrong.body);
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('an account without a password gets the same 401', async () => {
    const email = uniqueEmail('invited');
    await t.db.query('INSERT INTO users (id, email) VALUES (gen_random_uuid(), $1)', [email]);
    const response = await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email, password: 'any-password-at-all' })
      .expect(401);
    expect(response.body.code).toBe('invalid_credentials');
  });

  it('after sign-out, the session no longer works', async () => {
    const account = await register(t);
    await account.agent.get('/api/auth/me').expect(200);

    await account.agent.post('/api/auth/sign-out').expect(204);

    await account.agent.get('/api/auth/me').expect(401);
  });

  it('forgot-password answers an unknown email the same way and mails nothing', async () => {
    const account = await register(t);
    const unknownEmail = uniqueEmail('nobody');

    const known = await newAgent(t)
      .post('/api/auth/password/forgot')
      .send({ email: account.email })
      .expect(202);
    const unknown = await newAgent(t)
      .post('/api/auth/password/forgot')
      .send({ email: unknownEmail })
      .expect(202);
    expect(unknown.body).toEqual(known.body);

    await resetToken(account.email);
    expect(t.mail.filter({ to: unknownEmail })).toHaveLength(0);
  });

  it('reset ends the old sessions; the new password works and the old one does not', async () => {
    const account = await register(t);
    const otherDevice = newAgent(t);
    await otherDevice
      .post('/api/auth/sign-in')
      .send({ email: account.email, password: PASSWORD })
      .expect(200);

    await newAgent(t).post('/api/auth/password/forgot').send({ email: account.email }).expect(202);
    const token = await resetToken(account.email);
    const newPassword = 'a-brand-new-password';

    await newAgent(t)
      .post('/api/auth/password/reset')
      .send({ token, password: newPassword })
      .expect(204);

    await account.agent.get('/api/auth/me').expect(401);
    await otherDevice.get('/api/auth/me').expect(401);
    await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email: account.email, password: PASSWORD })
      .expect(401);
    const signedIn = await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email: account.email, password: newPassword })
      .expect(200);
    // The link proved the address.
    expect(signedIn.body.user.emailVerified).toBe(true);

    // The link works once.
    const reused = await newAgent(t)
      .post('/api/auth/password/reset')
      .send({ token, password: 'yet-another-password' })
      .expect(400);
    expect(reused.body.code).toBe('link_invalid');
  });

  it('a reset password must follow the password rules', async () => {
    const response = await newAgent(t)
      .post('/api/auth/password/reset')
      .send({ token: 'whatever', password: 'short' })
      .expect(400);
    expect(response.body.fields).toEqual({ password: 'password_too_short' });
  });

  it('the sixth sign-in in a minute from one address gets 429', async () => {
    const browser = newAgent(t);
    const email = uniqueEmail('throttled');
    for (let i = 0; i < 5; i += 1) {
      await browser.post('/api/auth/sign-in').send({ email, password: 'wrong-password' }).expect(401);
    }
    const sixth = await browser
      .post('/api/auth/sign-in')
      .send({ email, password: 'wrong-password' })
      .expect(429);
    expect(sixth.body.code).toBe('too_many_requests');
  });

  it('the eleventh sign-in to one email in 15 minutes gets 429, from any address', async () => {
    const account = await register(t);
    for (let i = 0; i < 10; i += 1) {
      await newAgent(t)
        .post('/api/auth/sign-in')
        .send({ email: account.email, password: 'wrong-password' })
        .expect(401);
    }
    // Even the right password, from a new address.
    await newAgent(t)
      .post('/api/auth/sign-in')
      .send({ email: account.email.toUpperCase(), password: PASSWORD })
      .expect(429);
  });
});
