import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import type { RenderedMail } from './templates.ts';

export interface OutgoingMail extends RenderedMail {
  readonly to: string;
  readonly template: string;
}

/** Delivers a rendered mail. */
export type Transport = (mail: OutgoingMail) => Promise<void>;

/**
 * Hands the mail to the server's own mail system (Uberspace: sendmail), which signs and delivers
 * it. No mail password is needed.
 */
export function sendmailTransport(from: string, path: string): Transport {
  const transporter = nodemailer.createTransport({ sendmail: true, path, newline: 'unix' });
  return async (mail) => {
    await transporter.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
  };
}

/**
 * Development and tests: each mail is written as a JSON file into a local folder (gitignored),
 * so codes can be read there. Never used on a server, and never logged.
 */
export function outboxTransport(dir: string): Transport {
  return async (mail) => {
    mkdirSync(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.json`;
    writeFileSync(join(dir, name), JSON.stringify(mail, null, 2), { mode: 0o600 });
  };
}
