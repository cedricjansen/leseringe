import { describe, expect, it } from 'vitest';
import { addToChangelog, bumpFor, changelogEntry, nextVersion } from './versioning.ts';

const c = (subject: string, body = '') => ({ subject, body });

describe('NFR-REL-006: the release picks patch, minor or major from the commit messages', () => {
  it('fix gives patch, feat minor, ! or BREAKING CHANGE major', () => {
    expect(bumpFor([c('fix: a')])).toBe('patch');
    expect(bumpFor([c('feat(books): a')])).toBe('minor');
    expect(bumpFor([c('feat!: a')])).toBe('major');
    expect(bumpFor([c('refactor(auth)!: a')])).toBe('major');
    expect(bumpFor([c('fix: a', 'BREAKING CHANGE: sessions end')])).toBe('major');
    expect(bumpFor([c('fix: a', 'BREAKING-CHANGE: sessions end')])).toBe('major');
  });

  it('takes the highest', () => {
    expect(bumpFor([c('fix: a'), c('feat: b'), c('docs: c')])).toBe('minor');
    expect(bumpFor([c('feat: b'), c('fix!: a')])).toBe('major');
  });

  it('releases nothing for docs, build or chore alone, or for other messages', () => {
    expect(bumpFor([c('docs: a'), c('build: b'), c('chore: c'), c('Merge branch x'), c('feature: no')])).toBeUndefined();
  });

  it('counts up, and starts at 1.0.0', () => {
    expect(nextVersion(undefined, 'patch')).toBe('1.0.0');
    expect(nextVersion(undefined, 'major')).toBe('1.0.0');
    expect(nextVersion('1.2.3', 'patch')).toBe('1.2.4');
    expect(nextVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(nextVersion('1.2.3', 'major')).toBe('2.0.0');
  });
});

describe('NFR-REL-003: each release is listed in the changelog', () => {
  it('lists breaking changes, features and fixes', () => {
    const entry = changelogEntry('1.1.0', '2027-01-05', [c('feat(map): world map'), c('fix: rings colour'), c('feat!: new sign-in'), c('docs: x')]);
    expect(entry).toBe(
      '## 1.1.0 (2027-01-05)\n\n### Breaking changes\n\n- new sign-in\n\n### Features\n\n- world map\n\n### Fixes\n\n- rings colour\n',
    );
  });

  it('puts the newest release first', () => {
    const first = addToChangelog('# Changelog\n\nIntro.\n', '## 1.0.0 (d)\n\nx\n');
    const second = addToChangelog(first, '## 1.0.1 (d)\n\ny\n');
    expect(second.indexOf('1.0.1')).toBeLessThan(second.indexOf('1.0.0'));
    expect(second.startsWith('# Changelog\n\nIntro.\n')).toBe(true);
  });
});
