import type { InMemoryMailTransport } from '@nestjs/mail';
import type TestAgent from 'supertest/lib/agent';
import type { TestApp } from './app';
import { newAgent, uniqueEmail } from './app';

export const PASSWORD = 'correct horse battery';

export interface Account {
  agent: TestAgent;
  email: string;
  userId: string;
}

/** The newest mail sent to `email`, and the token in its link. */
export function tokenFrom(
  mail: InMemoryMailTransport,
  email: string,
  path: string,
): string {
  const sent = mail.filter({ to: email });
  const last = sent[sent.length - 1];
  if (!last) throw new Error(`No mail was sent to ${email}.`);
  const token = last.link(path).searchParams.get('token');
  if (!token) throw new Error(`The mail to ${email} has no ${path} token.`);
  return token;
}

/** Registers through the API; the agent keeps the session cookie. */
export async function register(t: TestApp, email = uniqueEmail()): Promise<Account> {
  const agent = newAgent(t);
  const response = await agent
    .post('/api/auth/register')
    .send({ email, password: PASSWORD })
    .expect(201);
  return { agent, email, userId: response.body.user.id };
}

/** Registers and confirms the email by following the mailed link. */
export async function registerVerified(
  t: TestApp,
  email = uniqueEmail(),
): Promise<Account> {
  const account = await register(t, email);
  const token = tokenFrom(t.mail, email, '/verify-email');
  await account.agent.post('/api/auth/email/verify').send({ token }).expect(204);
  return account;
}

let codeSeed = 0;

/** A store code and slug no other test uses. */
export function uniqueStore(): { name: string; slug: string; storeCode: string } {
  codeSeed += 1;
  const n = Date.now() + codeSeed * 7919;
  const letters = Array.from({ length: 4 }, (_, i) =>
    String.fromCharCode(65 + (Math.floor(n / 26 ** i) % 26)),
  ).join('');
  return {
    name: `Store ${letters}`,
    slug: `store-${letters.toLowerCase()}-${n.toString(36)}`,
    storeCode: letters,
  };
}

/** A verified owner with a new store. */
export async function ownerWithStore(t: TestApp) {
  const account = await registerVerified(t);
  for (let tries = 0; tries < 5; tries += 1) {
    const store = uniqueStore();
    const response = await account.agent.post('/api/admin/stores').send(store);
    if (response.status === 201) {
      return { ...account, store, storeId: response.body.membership.storeId as string };
    }
    if (response.status !== 409) {
      throw new Error(`Store creation failed: ${response.status} ${JSON.stringify(response.body)}`);
    }
  }
  throw new Error('Could not find a free store code.');
}

/**
 * The owner adds an employee; the employee accepts the mailed link and is
 * signed in on their own agent.
 */
export async function employeeOf(
  t: TestApp,
  owner: Account,
  permissions: readonly string[] = [],
): Promise<Account & { membershipId: string }> {
  const email = uniqueEmail('staff');
  const added = await owner.agent
    .post('/api/admin/members')
    .send({ email, permissions })
    .expect(201);
  const token = tokenFrom(t.mail, email, '/accept-invitation');
  const agent = newAgent(t);
  const accepted = await agent
    .post('/api/auth/invitations/accept')
    .send({ token, password: PASSWORD })
    .expect(200);
  return { agent, email, userId: accepted.body.user.id, membershipId: added.body.id };
}
