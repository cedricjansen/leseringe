import { resolve } from 'node:path';
import { z } from 'zod';
import { defineModule } from '../../core/module.ts';
import { loadTemplates, render, type MailTemplate, type MailValues } from './templates.ts';
import { outboxTransport, sendmailTransport, type Transport } from './transport.ts';

export { MAIL_TEMPLATES, type MailTemplate } from './templates.ts';

/** Sends the app's emails, in the reader's language. */
export interface Mailer {
  send<T extends MailTemplate>(to: string, template: T, language: string, values: MailValues<T>): Promise<void>;
}

declare module '../../core/module.ts' {
  interface AppServices {
    mailer: Mailer;
  }
}

const settings = z.strictObject({
  /** Sender as shown to readers. Its domain must be a mail domain of the server (uberspace mail domain add). */
  from: z.string().min(3).max(200).default('Leseringe <noreply@leseringe.de>'),
  /** Name and address of the app, usable in the texts as {{appName}} and {{appUrl}}. */
  appName: z.string().min(1).max(60).default('Olympic Reading'),
  appUrl: z.url({ protocol: /^https?$/ }).default('https://leseringe.de'),
  /** Folder with the texts (<lang>.yaml) and the HTML frame (layout.html). */
  templates: z.string().min(1).default('config/mail'),
  /** sendmail on the server; outbox writes files for development and tests. */
  transport: z.enum(['sendmail', 'outbox']).default('sendmail'),
  sendmailPath: z.string().min(1).default('/usr/sbin/sendmail'),
  outboxDir: z.string().min(1).default('.outbox'),
});

export function createMailer(options: z.infer<typeof settings>, transport?: Transport): Mailer {
  const templates = loadTemplates(resolve(options.templates));
  const deliver =
    transport ?? (options.transport === 'outbox' ? outboxTransport(resolve(options.outboxDir)) : sendmailTransport(options.from, options.sendmailPath));
  return {
    async send(to, template, language, values) {
      const mail = render(templates, template, language, { ...values, appName: options.appName, appUrl: options.appUrl });
      await deliver({ ...mail, to, template });
    },
  };
}

/** Core module: email texts and delivery. Texts are checked at start. */
export const mailModule = defineModule({
  name: 'mail',
  core: true,
  settings,
  services: (ctx) => ({ mailer: createMailer(ctx.settings) }),
});
