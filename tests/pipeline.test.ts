import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

/** The npm scripts a command runs, following `npm run x` references. */
function steps(name: string): string[] {
  const command = scripts[name];
  if (command === undefined) throw new Error(`No script ${name}`);
  return command.split('&&').flatMap((part) => {
    const step = part.trim();
    const nested = /^npm run ([\w:-]+)$/.exec(step);
    return nested?.[1] ? [nested[1], ...steps(nested[1])] : [step];
  });
}

describe('NFR-CORE-TEST: one command runs every test', () => {
  it('npm test runs unit, integration and browser tests', () => {
    expect(steps('test')).toEqual(expect.arrayContaining(['test:unit', 'vitest run', 'test:browser', 'playwright test']));
  });

  it('the browser tests run against the built app', () => {
    expect(steps('test').indexOf('build:app')).toBeLessThan(steps('test').indexOf('test:browser'));
  });

  it('npm run check builds and runs all tests', () => {
    expect(steps('check')).toEqual(expect.arrayContaining(['build', 'test:unit', 'test:browser']));
  });
});

describe('every build runs the checks', () => {
  const build = steps('build');

  it('NFR-SEC-013: checks dependencies for known vulnerabilities, failing on high or critical', () => {
    expect(build).toContain('npm audit --audit-level=high');
  });

  it('NFR-SEC-021: scans for secrets', () => {
    expect(build).toContain('scan:secrets');
    expect(scripts['scan:secrets']).toMatch(/secretlint .*"\*\*\/\*"/);
  });

  it('NFR-CORE-EXT: runs the lint with the module boundary rule, failing on any finding', () => {
    expect(build).toContain('eslint --max-warnings=0 .');
  });

  it('NFR-CFG-006: checks that dependencies are pinned', () => {
    expect(build).toContain('scan:pins');
  });
});
