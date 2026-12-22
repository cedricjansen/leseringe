import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkLayout, checkTexts, loadTemplates, MailTemplateError, render } from './templates.ts';

const real = loadTemplates(join(import.meta.dirname, '..', '..', '..', '..', 'config', 'mail'));
const values = { code: '123456', minutes: 10, appName: 'Leseringe', appUrl: 'https://leseringe.de' };

const texts = (overrides: Record<string, unknown> = {}) => ({
  'sign-up-code': { subject: 'Code {{code}}', heading: 'Hi', body: 'Your code:\n\n{{code}}' },
  'reset-code': { subject: 'Reset', heading: 'Reset', body: '{{code}}' },
  'change-code': { subject: 'New', heading: 'New', body: '{{code}}' },
  'email-changed': { subject: 'New', heading: 'New', body: 'Changed' },
  'account-exists': { subject: 'Hi', heading: 'Hi', body: 'Sign in at {{appUrl}}' },
  ...overrides,
});

describe('mail templates can be configured in config/mail', () => {
  it('has every email in German and English', () => {
    // NFR-I18N-003, NFR-I18N-004: Spanish (Mexico) and Icelandic too.
    expect(Object.keys(real.languages).sort()).toEqual(['de', 'en', 'es', 'is']);
  });

  it('renders the code in subject, text and a code box, in the reader\'s language', () => {
    const mail = render(real, 'sign-up-code', 'de', values);
    expect(mail.language).toBe('de');
    expect(mail.subject).toBe('123456 ist dein Code für Leseringe');
    expect(mail.text).toContain('\n123456\n');
    expect(mail.text).toContain('10 Minuten');
    expect(mail.html).toMatch(/<p class="code"[^>]*>123456<\/p>/);
    expect(mail.html).toContain('<html lang="de">');
  });

  it('falls back to English for a language without texts', () => {
    expect(render(real, 'reset-code', 'fr', values).language).toBe('en');
  });

  it('escapes values in HTML and keeps them on one line', () => {
    const mail = render(real, 'sign-up-code', 'en', { ...values, appName: '<b>"x"</b>\r\nBcc: evil@example.org' });
    expect(mail.html).not.toContain('<b>');
    expect(mail.html).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('refuses unknown placeholders, missing codes, unknown or missing templates', () => {
    expect(() => checkTexts(texts(), 'en.yaml')).not.toThrow();
    expect(() => checkTexts(texts({ 'reset-code': { subject: 'x', heading: 'x', body: '{{code}} {{password}}' } }), 'en.yaml')).toThrow(/unknown \{\{password\}\}/);
    expect(() => checkTexts(texts({ 'reset-code': { subject: 'x', heading: 'x', body: 'no code' } }), 'en.yaml')).toThrow(/must contain \{\{code\}\}/);
    expect(() => checkTexts(texts({ welcome: { subject: 'x', heading: 'x', body: 'x' } }), 'en.yaml')).toThrow(MailTemplateError);
    expect(() => checkTexts({ 'sign-up-code': texts()['sign-up-code'] }, 'en.yaml')).toThrow(/reset-code/);
  });

  it('refuses a layout without content or with unknown placeholders', () => {
    expect(() => checkLayout('<p>{{heading}}</p>', 'layout.html')).toThrow(/\{\{content\}\}/);
    expect(() => checkLayout('{{content}} {{code}}', 'layout.html')).toThrow(/unknown \{\{code\}\}/);
  });

  it('needs English texts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'or-mail-'));
    writeFileSync(join(dir, 'layout.html'), '{{content}}');
    expect(() => loadTemplates(dir)).toThrow(/needs en\.yaml/);
  });
});
