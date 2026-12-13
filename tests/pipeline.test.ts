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

describe('NFR-DEP-001: build, release and deploy are each one command, started by hand', () => {
  it('has the commands', () => {
    expect(scripts['build']).toBeDefined();
    expect(scripts['release']).toBe('node scripts/deploy/release.ts');
    expect(scripts['deploy']).toBe('node scripts/deploy/deploy.ts production');
    expect(scripts['deploy:staging']).toBe('node scripts/deploy/deploy.ts staging');
  });

  it('never deploys or releases from another command or a lifecycle hook', () => {
    for (const [name, command] of Object.entries(scripts)) {
      if (['release', 'deploy', 'deploy:staging'].includes(name)) continue;
      expect(command, name).not.toMatch(/deploy\.ts|release\.ts|npm run (deploy|release)/);
    }
    for (const hook of ['postbuild', 'posttest', 'postcheck', 'postinstall', 'postrelease']) {
      expect(scripts[hook], hook).toBeUndefined();
    }
  });

  it('npm run build builds whatever branch is checked out', () => {
    expect(scripts['build']).not.toMatch(/main|checkout|tag/);
  });
});

describe('CI on GitHub runs the same checks and never deploys', () => {
  const workflow = readFileSync(join(root, '.github', 'workflows', 'check.yml'), 'utf8');

  it('NFR-CORE-TEST: runs npm run check', () => {
    expect(workflow).toMatch(/- run: npm run check$/m);
  });

  it('NFR-CFG-006: pins every action to an exact commit', () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map((m) => m[1] ?? '');
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });

  it('NFR-DEP-001: has no deploy or release step, and no write access', () => {
    expect(workflow).not.toMatch(/npm run (deploy|release)|ssh |secrets\./);
    expect(workflow).toMatch(/permissions:\n {2}contents: read/);
  });
});
