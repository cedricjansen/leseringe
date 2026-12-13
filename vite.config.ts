import { existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { buildInfoPath, computeVersion } from './src/server/core/version.ts';

const root = import.meta.dirname;

/** The same version the server reads, so frontend and backend always agree. */
function appVersion(): string {
  const file = buildInfoPath(root);
  if (existsSync(file)) return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
  return computeVersion(root);
}

/** The public repository, so the version on the Me screen links to its commit. */
function repository(): string {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { repository: { url: string } };
  return pkg.repository.url.replace(/\.git$/, '');
}

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()), __APP_REPOSITORY__: JSON.stringify(repository()) },
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
