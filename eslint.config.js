import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import local from './eslint-rules/index.js';

export default defineConfig([
  globalIgnores(['dist/', 'node_modules/', 'test-results/', 'playwright-report/']),
  js.configs.recommended,
  tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    plugins: { local },
    rules: {
      'local/module-boundaries': 'error',
      'local/no-sql-interpolation': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
      'no-restricted-syntax': [
        'error',
        { selector: 'CallExpression[callee.name="eval"]', message: 'eval is not allowed.' },
        { selector: 'NewExpression[callee.name="Function"]', message: 'new Function is not allowed.' },
      ],
    },
  },
  {
    // FR-NOTIF-001: the service worker runs in its own scope, not in a page.
    files: ['src/web/public/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // NFR-UI-015: runs in the page before the app, to apply the chosen appearance.
    files: ['src/web/public/theme.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'User input is never rendered as HTML (NFR-SEC-003).' },
        { property: 'outerHTML', message: 'User input is never rendered as HTML (NFR-SEC-003).' },
        { property: 'insertAdjacentHTML', message: 'User input is never rendered as HTML (NFR-SEC-003).' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: 'User input is never rendered as HTML (NFR-SEC-003).' },
        { selector: 'CallExpression[callee.name="eval"]', message: 'eval is not allowed.' },
        { selector: 'NewExpression[callee.name="Function"]', message: 'new Function is not allowed.' },
      ],
    },
  },
]);
