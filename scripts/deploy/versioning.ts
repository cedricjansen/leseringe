export type Bump = 'major' | 'minor' | 'patch';

export interface Commit {
  readonly subject: string;
  readonly body: string;
}

interface Parsed {
  readonly type: string;
  readonly breaking: boolean;
  readonly description: string;
}

const HEADER = /^(?<type>[a-z]+)(?:\([^)]*\))?(?<bang>!)?: (?<description>.+)$/;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: /m;

export function parseCommit(commit: Commit): Parsed | undefined {
  const match = HEADER.exec(commit.subject);
  if (!match?.groups) return undefined;
  const { type = '', bang, description = '' } = match.groups;
  return { type, breaking: bang === '!' || BREAKING_FOOTER.test(commit.body), description };
}

const ORDER: Record<Bump, number> = { patch: 1, minor: 2, major: 3 };

/** NFR-REL-006: fix gives patch, feat minor, ! or BREAKING CHANGE major. The highest wins. */
export function bumpFor(commits: readonly Commit[]): Bump | undefined {
  let best: Bump | undefined;
  for (const commit of commits) {
    const parsed = parseCommit(commit);
    if (!parsed) continue;
    const bump: Bump | undefined = parsed.breaking ? 'major' : parsed.type === 'feat' ? 'minor' : parsed.type === 'fix' ? 'patch' : undefined;
    if (bump && (!best || ORDER[bump] > ORDER[best])) best = bump;
  }
  return best;
}

export function nextVersion(previous: string | undefined, bump: Bump): string {
  if (previous === undefined) return '1.0.0';
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(previous);
  if (!match) throw new Error(`Cannot read the version "${previous}".`);
  const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (bump === 'major') return `${String(major + 1)}.0.0`;
  if (bump === 'minor') return `${String(major)}.${String(minor + 1)}.0`;
  return `${String(major)}.${String(minor)}.${String(patch + 1)}`;
}

/** The changelog entry for one release: breaking changes, features and fixes. */
export function changelogEntry(version: string, date: string, commits: readonly Commit[]): string {
  const sections: [string, string[]][] = [
    ['Breaking changes', []],
    ['Features', []],
    ['Fixes', []],
  ];
  for (const commit of commits) {
    const parsed = parseCommit(commit);
    if (!parsed) continue;
    if (parsed.breaking) sections[0]?.[1].push(parsed.description);
    else if (parsed.type === 'feat') sections[1]?.[1].push(parsed.description);
    else if (parsed.type === 'fix') sections[2]?.[1].push(parsed.description);
  }
  const body = sections
    .filter(([, items]) => items.length > 0)
    .map(([title, items]) => `### ${title}\n\n${items.map((i) => `- ${i}`).join('\n')}\n`)
    .join('\n');
  return `## ${version} (${date})\n\n${body || 'Maintenance release.\n'}`;
}

/** Puts the entry above earlier releases, below the file's heading. */
export function addToChangelog(changelog: string, entry: string): string {
  const firstRelease = changelog.search(/^## /m);
  if (firstRelease === -1) return `${changelog.trimEnd()}\n\n${entry}`;
  return `${changelog.slice(0, firstRelease)}${entry}\n${changelog.slice(firstRelease)}`;
}

export const TAG = /^v(\d+\.\d+\.\d+)-([0-9a-f]{7})$/;
