import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { z } from 'zod';

/**
 * Every email the app sends, with the values its text may use. Texts are in config/mail/<lang>.yaml,
 * the HTML frame in config/mail/layout.html; both are checked at start, so a typo stops the app
 * instead of reaching someone's inbox.
 */
export const MAIL_TEMPLATES = {
  'sign-up-code': { values: ['code', 'minutes'], required: ['code'] },
  'reset-code': { values: ['code', 'minutes'], required: ['code'] },
  /** To the new address, when someone changes theirs (FR-ACC-008). */
  'change-code': { values: ['code', 'minutes'], required: ['code'] },
  /** To the old and the new address, once it is changed. */
  'email-changed': { values: [], required: [] },
  /** Sent instead of a sign-up code when the address already has an account. */
  'account-exists': { values: [], required: [] },
} as const satisfies Record<string, { values: readonly string[]; required: readonly string[] }>;

export type MailTemplate = keyof typeof MAIL_TEMPLATES;
export type MailValues<T extends MailTemplate> = Record<(typeof MAIL_TEMPLATES)[T]['values'][number], string | number>;

/** Values every template and the layout may use. */
const GLOBAL_VALUES = ['appName', 'appUrl'] as const;
const LAYOUT_VALUES = [...GLOBAL_VALUES, 'lang', 'subject', 'heading', 'content', 'footer'] as const;
export const FALLBACK_LANGUAGE = 'en';

const PLACEHOLDER = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

const templateSchema = z.strictObject({
  subject: z.string().min(1).max(150),
  heading: z.string().min(1).max(150),
  body: z.string().min(1).max(4000),
  footer: z.string().max(1000).optional(),
});
const fileSchema = z.strictObject(
  Object.fromEntries(Object.keys(MAIL_TEMPLATES).map((name) => [name, templateSchema])) as Record<MailTemplate, typeof templateSchema>,
);

export type TemplateTexts = z.infer<typeof templateSchema>;
export interface MailTemplates {
  readonly layout: string;
  readonly languages: Readonly<Record<string, Readonly<Record<MailTemplate, TemplateTexts>>>>;
}

export class MailTemplateError extends Error {
  override name = 'MailTemplateError';
}

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}

/** Checks one language's texts: known templates only, known values only, required values present. */
export function checkTexts(raw: unknown, source: string): Record<MailTemplate, TemplateTexts> {
  const result = fileSchema.safeParse(raw);
  if (!result.success) {
    throw new MailTemplateError(`${source}: ${result.error.issues.map((i) => `${i.path.join('.') || '(top)'} ${i.message}`).join('; ')}`);
  }
  for (const [name, spec] of Object.entries(MAIL_TEMPLATES) as [MailTemplate, (typeof MAIL_TEMPLATES)[MailTemplate]][]) {
    const texts = result.data[name];
    const allowed: readonly string[] = [...GLOBAL_VALUES, ...spec.values];
    for (const [field, text] of Object.entries(texts)) {
      const unknown = placeholders(text ?? '').filter((p) => !allowed.includes(p));
      if (unknown.length > 0) {
        throw new MailTemplateError(`${source}: ${name}.${field} uses unknown {{${unknown.join('}}, {{')}}}; allowed: ${allowed.join(', ')}.`);
      }
    }
    for (const value of spec.required) {
      if (!placeholders(texts.body).includes(value)) throw new MailTemplateError(`${source}: ${name}.body must contain {{${value}}}.`);
    }
  }
  return result.data;
}

export function checkLayout(layout: string, source: string): string {
  const unknown = placeholders(layout).filter((p) => !(LAYOUT_VALUES as readonly string[]).includes(p));
  if (unknown.length > 0) throw new MailTemplateError(`${source}: unknown {{${unknown.join('}}, {{')}}}; allowed: ${LAYOUT_VALUES.join(', ')}.`);
  if (!placeholders(layout).includes('content')) throw new MailTemplateError(`${source}: must contain {{content}}.`);
  return layout;
}

/** Loads config/mail: layout.html and one <lang>.yaml per language; English is required. */
export function loadTemplates(dir: string): MailTemplates {
  const languages: Record<string, Record<MailTemplate, TemplateTexts>> = {};
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    throw new MailTemplateError(`Cannot read the mail folder ${dir}.`);
  }
  for (const file of files) {
    const match = /^([a-z]{2,3})\.yaml$/.exec(file);
    if (!match?.[1]) continue;
    const source = join(dir, file);
    const doc = parseDocument(readFileSync(source, 'utf8'), { uniqueKeys: true, logLevel: 'silent' });
    const problems = [...doc.errors, ...doc.warnings];
    if (problems.length > 0) throw new MailTemplateError(`${source}: ${problems.map((p) => p.message).join('; ')}`);
    languages[match[1]] = checkTexts(doc.toJS(), source);
  }
  if (!languages[FALLBACK_LANGUAGE]) throw new MailTemplateError(`${dir} needs ${FALLBACK_LANGUAGE}.yaml.`);
  const layoutPath = join(dir, 'layout.html');
  let layout: string;
  try {
    layout = readFileSync(layoutPath, 'utf8');
  } catch {
    throw new MailTemplateError(`Cannot read ${layoutPath}.`);
  }
  return { layout: checkLayout(layout, layoutPath), languages };
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** Fills placeholders; values never contain line breaks, so they cannot add mail headers. */
function fill(text: string, values: Readonly<Record<string, string>>, escape: (v: string) => string = (v) => v): string {
  return text.replace(PLACEHOLDER, (_whole, name: string) => escape(values[name] ?? ''));
}

export interface RenderedMail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly language: string;
}

/**
 * Renders a mail in the reader's language (English if there is no file for it). The body is written
 * once: paragraphs are separated by blank lines, and a line that is only {{code}} becomes a large
 * code box in the HTML version.
 */
export function render<T extends MailTemplate>(
  templates: MailTemplates,
  template: T,
  language: string,
  values: MailValues<T> & Record<(typeof GLOBAL_VALUES)[number], string>,
): RenderedMail {
  const used = templates.languages[language] ? language : FALLBACK_LANGUAGE;
  const texts = (templates.languages[used] ?? templates.languages[FALLBACK_LANGUAGE])?.[template];
  if (!texts) throw new MailTemplateError(`No texts for ${template}.`);
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) clean[key] = String(value).replace(/[\r\n\u{2028}\u{2029}]+/gu, ' ');

  const subject = fill(texts.subject, clean);
  const heading = fill(texts.heading, clean);
  const body = texts.body.replace(/\r\n?/g, '\n').trim();
  const footer = texts.footer ? fill(texts.footer.trim(), clean) : '';

  const text = [heading, '', fill(body, clean), ...(footer ? ['', '--', footer] : [])].join('\n') + '\n';
  const content = body
    .split(/\n{2,}/)
    .map((paragraph) =>
      /^\{\{\s*code\s*\}\}$/.test(paragraph.trim())
        ? `<p class="code" style="font-size:32px;font-weight:600;letter-spacing:6px;margin:24px 0;padding:16px;text-align:center;border-radius:12px;background:#f2f2f7;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${escapeHtml(clean['code'] ?? '')}</p>`
        : `<p style="margin:0 0 14px">${fill(paragraph, clean, escapeHtml).replace(/\n/g, '<br>')}</p>`,
    )
    .join('\n');
  const html = fill(
    templates.layout,
    { appName: escapeHtml(clean['appName'] ?? ''), appUrl: escapeHtml(clean['appUrl'] ?? ''), lang: used, subject: escapeHtml(subject), heading: escapeHtml(heading), footer: escapeHtml(footer).replace(/\n/g, '<br>'), content },
    (v) => v,
  );
  return { subject, text, html, language: used };
}
