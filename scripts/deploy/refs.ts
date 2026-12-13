import { git, isClean, tryGit } from './git.ts';
import { TAG } from './versioning.ts';

export interface Deployable {
  readonly commit: string;
  readonly version: string;
  readonly label: string;
}

function packageVersionAt(cwd: string, commit: string): string {
  return (JSON.parse(git(cwd, 'show', `${commit}:package.json`)) as { version: string }).version;
}

/**
 * NFR-DEP-002: production takes the latest release, or a named earlier release tag, and refuses
 * anything else: branches, commits, other tags, and tags that are not on main.
 */
export function resolveProductionRelease(cwd: string, requested?: string): Deployable {
  let tag = requested;
  if (tag === undefined) {
    tag = git(cwd, 'tag', '--list', 'v*', '--sort=-v:refname').split('\n').find((t) => TAG.test(t));
    if (!tag) throw new Error('There is no release yet. Create one with: npm run release');
  }
  const match = TAG.exec(tag);
  if (!match) throw new Error(`"${tag}" is not a release tag (vx.y.z-hash). Production only takes releases.`);
  if (tryGit(cwd, 'cat-file', '-t', `refs/tags/${tag}`) !== 'tag') {
    throw new Error(`"${tag}" is not a release tag made by npm run release.`);
  }
  const commit = git(cwd, 'rev-parse', '--verify', `refs/tags/${tag}^{commit}`);
  if (commit.slice(0, 7) !== match[2]) throw new Error(`The tag ${tag} does not point at commit ${match[2] ?? ''}.`);
  if (tryGit(cwd, 'merge-base', '--is-ancestor', commit, 'main') === undefined) {
    throw new Error(`The release ${tag} is not on main.`);
  }
  if (packageVersionAt(cwd, commit) !== match[1]) throw new Error(`package.json at ${tag} does not say ${match[1] ?? ''}.`);
  return { commit, version: tag.slice(1), label: tag };
}

/** NFR-DEP-006: staging takes any committed state, by default the checked-out commit. */
export function resolveStagingRef(cwd: string, requested?: string): Deployable {
  if (requested === undefined && !isClean(cwd)) {
    throw new Error('The working tree has changes. Commit them first: staging deploys commits only.');
  }
  const ref = requested ?? 'HEAD';
  const commit = tryGit(cwd, 'rev-parse', '--verify', `${ref}^{commit}`);
  if (!commit) throw new Error(`Unknown branch, tag or commit "${ref}".`);
  const label = requested ?? (tryGit(cwd, 'symbolic-ref', '--short', 'HEAD') ?? commit.slice(0, 7));
  return { commit, version: `${packageVersionAt(cwd, commit)}-${commit.slice(0, 7)}`, label };
}
