import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildInfoPath, computeVersion } from '../src/server/core/version.ts';

/** Fixes the version for this build; the server and the frontend both read it (NFR-REL-001). */
const root = resolve(import.meta.dirname, '..');
const file = buildInfoPath(root);
const version = computeVersion(root);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify({ version }, null, 2)}\n`);
console.log(`Building version ${version}`);
