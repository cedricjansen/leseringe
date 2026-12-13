# Olympic Reading

A private reading challenge web app. See `CLAUDE.md` for working rules and `docs/` for requirements and tasks.

## Setup

Needs Node.js 26.15.0 (see `.node-version`).

```sh
npm ci                                # installs exactly the locked versions and sets up the git hooks
npx playwright install chromium       # once, for the browser tests
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API server on port 3000 (restarts on change) and Vite on port 5173, which forwards `/api` |
| `npm test` | Builds the app, then runs unit, integration and browser tests |
| `npm run build` | Pin check, secret scan, dependency audit, lint, type check, then builds into `dist/` |
| `npm run check` | `build` plus all tests: the local check before merging (runs automatically on a merge into `main`) |
| `npm start` | Runs the built app (`PORT`, `HOST`, `APP_CONFIG` from the environment) |

## Layout

```
config/app.yaml           which modules are on, and their settings (no secrets)
src/server/core/          config loading, module contract, app factory, jobs, version
src/server/modules/<m>/   one folder per feature; others import only its index.ts
src/server/registry.ts    every server module built into the app
src/web/core/             frontend module contract
src/web/modules/<m>/      the screens of a feature
src/web/registry.ts       every frontend module built into the app
eslint-rules/             the module boundary rule
scripts/                  build, pin check and git hook scripts
tests/, e2e/              repository-wide tests and browser tests
```

### Adding a module

1. Create `src/server/modules/<name>/index.ts` exporting `defineModule({ name, routes, jobs, settings, dependsOn })`.
   Its routes are mounted under `/api/<name>`.
2. Add one line to `src/server/registry.ts`.
3. For screens, create `src/web/modules/<name>/index.ts` and add one line to `src/web/registry.ts`.
4. Switch it on in `config/app.yaml`: `<name>: { enabled: true }`.

The lint fails the build if code imports another module's files other than its `index.ts`, or if
anything outside a `db/` folder uses the database driver.

## Versions and branches

- Versions are `x.y.z-hash`: `package.json` version plus the first 7 characters of the built commit,
  fixed in `dist/build-info.json` at build time and shared by server and frontend.
- Commits on `main` are refused by the pre-commit hook; only the release command may commit there
  (it sets `OLYMPIC_RELEASE=1`). Merges into `main` run `npm run check` first.
- Dependency updates arrive on their own branch (`fix/deps-...`), installed with exact versions (`.npmrc` sets `save-exact`).
