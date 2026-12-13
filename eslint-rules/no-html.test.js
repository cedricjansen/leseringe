import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

async function lint(code) {
  const eslint = new ESLint({ cwd: root });
  const [result] = await eslint.lintText(code, { filePath: path.join(root, 'src/web/modules/demo/Demo.tsx') });
  return result?.messages.map((m) => m.message) ?? [];
}

describe('NFR-SEC-003: user input is never rendered as HTML', () => {
  it('refuses dangerouslySetInnerHTML', async () => {
    expect(await lint('export const A = ({ t }: { t: string }) => <p dangerouslySetInnerHTML={{ __html: t }} />;\n')).toContainEqual(
      expect.stringMatching(/never rendered as HTML/),
    );
  });

  it('refuses innerHTML, outerHTML and insertAdjacentHTML', async () => {
    const messages = await lint(
      'export function f(e: HTMLElement, t: string) {\n  e.innerHTML = t;\n  e.outerHTML = t;\n  e.insertAdjacentHTML("beforeend", t);\n}\n',
    );
    expect(messages.filter((m) => /never rendered as HTML/.test(m))).toHaveLength(3);
  });

  it('accepts text rendered by React, which escapes it', async () => {
    expect(await lint('export const A = ({ t }: { t: string }) => <p>{t}</p>;\n')).toEqual([]);
  });
});
