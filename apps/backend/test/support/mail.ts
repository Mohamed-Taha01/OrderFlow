import { MailTransport, InMemoryMailTransport } from '@nestjs/mail';
import type { TestingModuleBuilder } from '@nestjs/testing';

/** Replaces the app's mail transport with one that keeps every mail in memory. */
export function withInMemoryMail(builder: TestingModuleBuilder): {
  builder: TestingModuleBuilder;
  mail: InMemoryMailTransport;
} {
  const mail = new InMemoryMailTransport();
  return {
    builder: builder.overrideProvider(MailTransport).useValue(mail),
    mail,
  };
}
