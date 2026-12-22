# Leseringe

A private reading challenge web app. See `CLAUDE.md` for working rules and `docs/tasks.md` for tasks.
Requirements, the design mockup and the security review are kept locally in `docs/` and are not
published (see `.gitignore`).

## Setup

Needs Node.js 26.15.1 (see `.node-version`), the version Uberspace runs. With fnm: `fnm use`.

```sh
npm ci                                # installs exactly the locked versions and sets up the git hooks
npx playwright install chromium       # once, for the browser tests
npm run db:up                         # local PostgreSQL 18 in Docker on 127.0.0.1:55432
DATABASE_URL=postgres://postgres@127.0.0.1:55432/olympic_reading npm run db:migrate
```

The local database (`compose.yaml`) is for development and tests only: no password, reachable only
from this PC, image pinned by digest. Tests create and drop their own databases in it.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API server on port 3000 (restarts on change) and Vite on port 5173, which forwards `/api` |
| `npm test` | Builds the app, then runs unit, integration and browser tests |
| `npm run build` | Pin check, secret scan, dependency audit, lint, type check, then builds into `dist/` |
| `npm run check` | `build` plus all tests: the local check before merging (runs automatically on a merge into `main`, and on GitHub for every push) |
| `npm start` | Runs the built app (`DATABASE_URL`, `PORT`, `HOST`, `APP_CONFIG` from the environment) |
| `npm run db:up` / `db:down` | Starts / stops the local PostgreSQL container |
| `npm run db:migrate` | Applies pending migrations to `DATABASE_URL` (`-- down 1` rolls back one) |

## Layout

```
config/app.yaml           which modules are on, and their settings (no secrets)
src/server/core/          config loading, module contract, app factory, jobs, version
src/server/core/db/       connection pool, transactions, migration runner
src/server/modules/<m>/   one folder per feature; others import only its index.ts
  db/                     the module's queries; the only place that uses the database driver
  db/migrations/          <UTC timestamp>_<what>.sql with -- Up Migration / -- Down Migration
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
   Its routes are mounted under `/api/<name>`. Every route declares who may call it,
   `config.permission`: `'public'`, `'signedIn'`, `'appAdmin'` or `{ group: 'member' | 'admin', param: 'groupId' }`
   (non-members get 404, members without the role 403). Every input has a `z.strictObject` schema
   (`params`, `querystring`, `body`); text fields use `text(max)` from `core/security/text.ts`, which
   removes control and text-direction characters first. Every route also declares its audit event in its config:
   `{ config: { audit: { action: 'books.read', target: 'id' } } }`, or `audit: false` for routes that
   neither read protected data nor change anything. The app does not start otherwise. Declared
   routes are audited automatically (allowed, denied or failed, with the request ID).
2. Add one line to `src/server/registry.ts`.
3. For screens, create `src/web/modules/<name>/index.ts` and add one line to `src/web/registry.ts`.
   A module fills a tab (`{ tab: 'activity' | 'map' | 'add' | 'group', component }`) or adds a
   section to the Me screen (`meSection`). Its text goes in `src/web/modules/<name>/i18n/<lang>.json`
   and is used as `t('<name>.<key>')`; a test fails if a key is missing in any language. A new
   language needs only new language files. The shell's own text is in `src/web/i18n/`.
   Home screen icons are drawn from `src/web/public/icon.svg`: run `node scripts/icons.ts` after changing it.
4. Switch it on in `config/app.yaml`: `<name>: { enabled: true }`.

The lint fails the build if code imports another module's files other than its `index.ts`, if
anything outside a `db/` folder uses the database driver, or if SQL text is built from values
instead of parameters (`$1`, `$2`, ...). Migrations of all modules run in timestamp order, whether
a module is switched on or not, so switching a module off keeps its data.

## Environments

`config/app.yaml` is production. Each environment changes only what differs, in
`config/app.<environment>.yaml`, chosen by `APP_ENV`: `staging` (set by the deployed service),
`development` (`npm run dev`) and `test` (browser tests).

## Invitations

An account can only be made through an invitation link (FR-AUTH-006), in every environment. A
group admin creates links in the group's settings; each works for anyone for 7 days and can be
revoked. The token sits after `#` in the link (`/join#…`), so it never reaches server logs, and
only its hash is stored.

The first account of a server comes from a one-use admin link that makes its user app admin:

```
npm run invite:admin -- staging       # or production
```

It is created on the server and printed only on this PC. Someone already signed in who opens it
becomes app admin with their account. Locally, `DATABASE_URL=… node scripts/invite-admin.ts
http://localhost:5173` does the same for the development database.

## Sign-in and email

Sign-in uses Better Auth with Argon2id passwords. Its own HTTP endpoints are not exposed; the auth
module's routes call it, so all security checks apply. A person signs up with name, email and
password (or a passkey); the account is created only after the 6-digit code from the email is
entered.

- Email addresses are stored only encrypted (`users.email_encrypted`), and found by a keyed hash.
- Session tokens and codes are stored only as hashes. Better Auth stores session tokens in plain
  text, so `modules/auth/db/session-tokens.ts` hashes them between Better Auth and the database.
- Sessions last 180 days and are extended each day the app is used.

**Passkeys** (Face ID on an iPhone) work without setup: they are bound to the app's address
(`baseUrl`), so a passkey made on staging works only on staging. Someone signing up chooses
"Use Face ID (passkey)" instead of a password; after the emailed code, the phone saves the passkey.
Only its public key is stored (`passkeys` table). Browser tests use Chromium's virtual
authenticator, and run on `localhost`, because passkeys need a domain name.

**Google** is switched on per environment by the Google client's ID in the config
(`modules.auth.google.clientId`); its secret is a server secret. New Google accounts need an
invitation link, as all accounts do; people with an account (also one made with a password and the
same address) sign in without one. The address is stored as with email sign-up, and none of
Google's tokens are kept. To set it up:

1. In the Google Cloud Console, create a project, then under "Google Auth Platform" set up the
   consent screen (app name Leseringe, support address, the domain `leseringe.de`; scopes: email,
   profile, openid only), and publish it.
2. Create an OAuth client of type "Web application" with these authorised redirect URIs:
   `https://leseringe.de/api/auth/callback/google` and
   `https://staging.leseringe.de/api/auth/callback/google`.
3. Put the client ID (not secret) into `config/app.yaml` and `config/app.staging.yaml` under
   `auth: google: clientId:`.
4. Give each server the secret, typed in without showing it:
   `npm run secrets -- set staging GOOGLE_CLIENT_SECRET` (and `production`).

**Mail templates** are in `config/mail/`: one file per language (`en.yaml`, `de.yaml`, ...) with a
subject, heading, body and footer per email, and `layout.html`, the HTML frame of every email.
Edit them freely: the app checks them at start (unknown placeholders, missing `{{code}}`,
missing English) and refuses to start on a mistake. The body is written once and sent as plain
text and HTML; a line that is only `{{code}}` becomes a large code box. A new language needs only
a new file; readers without one get English. To add an email, list it in
`src/server/modules/mail/templates.ts` and write it in every language file.

Mail is sent through the server's own `sendmail`, from `noreply@leseringe.de` (the domain is an
Uberspace mail domain, so no mail password is needed). In development and tests, mails are
written to `.outbox/` instead; codes can be read there.

## Books

The Add tab searches [Open Library](https://openlibrary.org) and, if that fails, Google Books.
Only the words searched for leave the server; readers' devices never talk to these services.
Covers are fetched by the server too, only from those services' cover addresses (https, no
private addresses, every redirect checked, size and time limited), and are kept in memory.
A book can always be entered by hand.

Settings in `config/app.yaml` under `books`: `search` (on by default; off offers only the own
entry) and `searchesPerMinute` per address (default 30). The browser tests switch the search off.

### Rings and seasons

A ring fills when a book for it is finished; a started book leaves it grey. A season is a
calendar year in Berlin time, starting with 2027; books finished before 2027 count for 2027.
A new year starts a new season by itself, and earlier seasons stay viewable on the profile.
Profiles are shown only to people sharing a group.

### Activity and status bar

The Activity tab shows what people sharing a group started and finished, newest first, by
month; older entries load on scroll. The switcher at the top shows one group or all of the
user's groups (each entry once); the choice is remembered on the device and shared with the
Group tab. The status bar above the tab bar shows the newest book being read and opens
"finish"; without one it leads to the Add tab.

Entries take reactions: any single emoji (the server refuses text or two emojis), up to 20
different ones per person and entry. Tapping one's own reaction takes it back. Hovering or
pressing and holding a reaction names who reacted, counting only people who share a group
with the viewer. Un-finishing a book removes its finish entry's reactions.

## Map

The `map` module shows the books of everyone in the chosen group (or all groups) on a
full-screen world map, as pins in each book's country, or in the middle of its continent when
it has none. Started books have a hollow pin, finished ones a filled one; nearby pins join into
a cluster that shows its rings' colours, and tapping it lists its books.

- The map data comes from [OpenFreeMap](https://openfreemap.org) (OpenStreetMap), but always
  through the app: `/api/map/tiles/*` fetches only map tiles, the tile list and the two fonts
  the map uses, for signed-in people, and keeps them in memory (`cacheMegabytes`). Readers'
  browsers never contact the map service, so it learns nothing about them, and the page's
  content security policy stays closed.
- Below zoom 3 the map draws continents from the Natural Earth data shipped with the app
  (`src/web/modules/map/data/`), which saves loading large world tiles. Countries are tinted
  in their ring's colour; Russia and Turkey take Europe's, Kazakhstan Asia's, and a book in a
  two-continent country is placed in the part that matches its ring.
- Readers can move the pins of their own books (FR-MAP-006): tap the pin, "Move pin", then
  drag it or tap a place. The book's country is outlined, and the pin only stays inside it; the
  server checks the same against `src/server/modules/books/data/borders.json` (Natural Earth
  1:50m, about 100 m precise; Gibraltar drawn by hand). Changing the book's country, or
  "Automatic place", puts the pin back.
- `map.tiles: false` turns the map service off (the tests do this); the outlines and pins still
  show.

## Profile photos

The `photos` module (FR-PROF-002, NFR-SEC-010) lets everyone add a photo on the Me screen; it
then shows wherever they appear (board, group, map pins), and their initial without one.

- After picking a picture, it is moved and zoomed into place in its circle (a finger drag, two
  fingers or the slider); the phone then sends that square at 640 px (an iPhone's HEIC included).
  The server checks what the file really is (JPEG, PNG or WebP), refuses huge images before
  decoding them, turns the photo upright, crops it square and encodes a new 320 px JPEG. No
  metadata of the upload (location, camera, date) is kept, and the upload itself never is.
- Photos are stored in the database (table `photos`), so the nightly encrypted backup holds
  them, and are shown only to their owner and people sharing a group with them.
- Settings: `maxUploadMegabytes` (8), `uploadsPerHour` per address (20).

## Photographed covers

Where the book services have no cover, or a wrong one, a reader can photograph their own book
(FR-BOOK-018, part of the `books` module): the camera badge on the cover, when adding a book
without a cover, when editing one, and on the page of one's own book.

- The phone straightens the photo between the four corners the reader sets and sends only that
  cut-out. The server checks and re-encodes it like a profile photo, at 480 × 720 px, without
  location or other metadata.
- Photos are stored in the table `cover_photos`; a book names its photo as `photo:<id>`. They are
  shown only to people who may see a book or list entry with it. Someone in the reader's groups who adds the
  same book without a cover gets the photo too.
- A photo is deleted with the last book using it, and always with the account of the person who
  took it. One taken for a book that was never added goes after a day.
- Settings: `maxUploadMegabytes` (8), `coverPhotosPerHour` per address (40).

## Deleting an account

Everyone can delete their own account at the bottom of the Me screen (FR-ACC-001), after a
confirmation. Books, reviews, reactions, the photo, notification devices and sign-in data
(sessions, password, passkeys, Google link) go with it; groups where they were the only member
are deleted. Audit events keep only the random ID. It is refused:

- when the session was not signed in within the last 15 minutes: sign in again first;
- while they are the only admin of a group that still has members: the answer names the groups;
- to the only app admin, so admin tasks always stay possible.

## Book search key

Google Books shares one daily limit among everybody who asks without a key; once it is used up, it
answers nobody. With a key of its own (free, Google Cloud console: enable "Books API", create an
API key, restrict it to that API) the app has its own limit. Optional; without it, Open Library still answers.

`npm run secrets -- set <staging|production> GOOGLE_BOOKS_KEY` asks for it without showing it. It is
sent to `www.googleapis.com` only, as a header.

## Notifications

The `notifications` module (FR-NOTIF-001) sends web push notifications: when someone in one's
groups starts or finishes a book, and when someone reacts to one's own post.

- Each device switches them on for itself on the Me screen (the browser asks for permission
  first). Once on, each person chooses what they hear about: reactions, finished books, started
  books; all three are on at first. On iPhone and iPad this works only when the app was added to
  the home screen and opened from there (iOS 16.4 or later).
- The server needs a key: `npm run secrets -- generate <staging|production> PUSH_KEY`. It is
  made on the server and never leaves it; the public key that browsers get follows from it.
  Without it the Me screen shows no notification settings. Replacing the key means every device
  must switch notifications on again.
- Messages go only to the push services of Apple, Google, Mozilla and Microsoft (NFR-SEC-019),
  are encrypted for the device, carry a reader's name and a book title, and are kept by the push
  service for one day at most. The same news is sent once an hour at most. Devices the push
  service no longer knows are forgotten. Nothing about who was told what is logged.
- `sw.js` is the app's service worker; it only shows these messages and opens the app on a tap.

## Logs and audit

- stdout gets one JSON line per request: time, random request ID, method, route pattern, status,
  duration. Only allow-listed fields are written (`src/server/core/log.ts`): never addresses,
  headers, bodies, names, emails or other personal data. Errors are logged by type and code only.
  Each response carries its request ID in `X-Request-Id`.
- Audit events go to the `audit_events` table: time, random actor ID, action, target ID, result,
  request ID. The database refuses changes and deletions, except for events older than 12 months,
  which the audit module removes daily.

## Versions and branches

- Versions are `x.y.z-hash`: `package.json` version plus the first 7 characters of the built commit,
  fixed in `dist/build-info.json` at build time and shared by server and frontend.
- Commits on `main` are refused by the pre-commit hook; only the release command may commit there
  (it sets `OLYMPIC_RELEASE=1`). Merges into `main` run `npm run check` first.
- Dependency updates arrive on their own branch (`fix/deps-...`), installed with exact versions (`.npmrc` sets `save-exact`).

## Releasing and deploying

Everything is started by hand from this PC; nothing deploys by itself. The server is set in
`config/deploy.yaml`; its host key is pinned in `deploy/known_hosts`. The SSH key must be in the
Windows ssh-agent (`ssh-add -l` in PowerShell shows it).

| Command | What it does |
|---|---|
| `npm run release [-- major\|minor\|patch]` | On a clean `main`: runs `npm run check`, picks the version from the commit messages (`fix:` patch, `feat:` minor, `!`/`BREAKING CHANGE` major; the first release is 1.0.0), writes `CHANGELOG.md`, commits and tags `vx.y.z-hash` |
| `npm run deploy [-- vx.y.z-hash]` | Deploys the latest release, or a named earlier one, to production. Refuses anything that is not a release on `main` |
| `npm run deploy:staging [-- branch]` | Deploys the checked-out commit (or a named branch) to staging |
| `npm run demo -- staging [--remove]` | Puts made-up readers with timed books in a group "Demo (sample data)" on staging and prints a link to join it; `--remove` deletes the group and those readers (only accounts without any sign-in). Refuses production |
| `npm run deploy:setup -- staging\|production` | One-time, repeatable server set-up: folders, database, domain, web backend, service |
| `npm run secrets -- list\|generate\|set\|remove\|show <target> [NAME]` | Manages a target's secrets |

A deployment builds the commit in a clean checkout (with all checks), uploads it, installs the
production dependencies, then on the server: dumps the database, runs the migrations, switches to
the new release, restarts the service and checks health and version. If the check fails, the
previous release is started again automatically.

**Migrations must keep the previous release working**: add tables and columns first; remove or
rename them only in a later release, once no running release uses them.

### Secrets

No secret is stored on this PC, in the repository or in `config/`.

- The database password stays in `~/.pgpass` on the server, where Uberspace manages it. To change
  it, follow the Uberspace manual (ALTER ROLE, then update `~/.pgpass`) and restart the services.
- App secrets are encrypted on the server with `systemd-creds` and decrypted by systemd only for
  the app's service. `npm run secrets -- generate staging AUTH_SECRET` makes a random value on the
  server that nobody sees; `set` asks for a value without showing it. The service restarts so the
  change takes effect. Staging and production have separate secrets.
- Sign-in needs three, each made once per server with `generate`: `AUTH_SECRET` (signs session
  cookies), `EMAIL_KEY` (encrypts email addresses) and `EMAIL_HASH_KEY` (the keyed hash users are
  found by). Changing `EMAIL_KEY` or `EMAIL_HASH_KEY` makes existing accounts unreadable, so
  generate them once and keep them; changing `AUTH_SECRET` signs everyone out.
- `generate` never replaces an existing secret; to change one on purpose, `remove` it first.
- `show` prints a secret, but only into a terminal window (never into a file, pipe or log). Run it
  yourself in PowerShell, not through an assistant, so the value is seen by you alone.
- Development and tests use stand-in values from `scripts/dev-secrets.ts`, which start with
  `dev-` and are refused in production.

### Backups

Every night (production 03:30, staging 04:15, Berlin time) a systemd timer on the server runs
`scripts/backup.ts` from the current release (NFR-SEC-014, NFR-SEC-017):

1. dumps the database and encrypts the dump with gpg (AES-256) under `BACKUP_KEY`, a random
   secret only the backup job gets, into `~/olympic-reading/<target>/backups/`;
2. restores that file into the target's separate restore database (`jansence_restore`,
   `jansence_staging_restore`), checks that tables and migrations match and that no table with
   rows came back empty, then empties the restore database again;
3. keeps the newest 14 (staging 5) backups; older ones go only after a backup succeeded.

Once `ALERT_EMAIL` is set, each night's result is mailed there (NFR-SEC-023): a short report
(file size, tables, rows, backups kept) when it succeeded, an alert when it failed. If neither
comes, the backup did not run.

Uberspace also dumps every database each night, unencrypted, and keeps those seven weeks.

Set up once per target, then the timer starts with the next deploy:

    npm run deploy:setup -- production
    npm run secrets -- generate production BACKUP_KEY
    npm run secrets -- set production ALERT_EMAIL      # where reports and alerts go; asked hidden

**Keep a copy of `BACKUP_KEY`** in your password manager (`npm run secrets -- show production
BACKUP_KEY`, in your own terminal). Without it, the backups cannot be read if the server is lost.
Never `remove` it: every backup made with it would become unreadable.

To see the state: `ssh jansence@kore.uberspace.de journalctl --user -u olympic-reading-production-backup --since -2d`.
To run a backup now: `systemctl --user start olympic-reading-production-backup` on the server.

To restore a backup into a database (on the server; the key file must not stay on disk):

    systemd-run --user --pipe --wait --quiet \
      -p LoadCredentialEncrypted=BACKUP_KEY:$HOME/.config/olympic-reading/production/credentials/BACKUP_KEY.cred \
      sh -c 'gpg --batch --pinentry-mode loopback --passphrase-file "$CREDENTIALS_DIRECTORY/BACKUP_KEY" \
        --decrypt ~/olympic-reading/production/backups/<file>.dump.gpg' \
      | pg_restore --no-owner --no-privileges --clean --if-exists --exit-on-error -d jansence

Elsewhere, put the saved key into a file readable only by you and use `--passphrase-file` with it.

**Not confirmed**: whether Uberspace encrypts the server's disk (NFR-SEC-017). From inside the
server it is a plain ext4 partition. The owner accepted this as an open risk on 13 December 2026.

### Node.js on the server

Uberspace provides Node.js 26 and updates its patch version by itself. When a deploy warns that
the server runs another patch version, move `.node-version` and `engines.node` to it (branch,
`npm ci`, `npm run check`, merge).
