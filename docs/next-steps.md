# Next steps

Where things stand at the end of 13 December 2026, and what is left. Read this first in a new
session, together with `CLAUDE.md` and `docs/tasks.md`.

## Where things stand

| | Version | Notes |
|---|---|---|
| `main` | dbae935 | All checks pass (526 unit, 58 browser tests); GitHub CI green |
| Staging (staging.leseringe.de) | 1.0.0-dbae935 | Everything below; secrets: AUTH_SECRET, EMAIL_KEY, EMAIL_HASH_KEY, BACKUP_KEY, ALERT_EMAIL, PUSH_KEY |
| Production (leseringe.de) | 1.0.0-b3ce2ad | The first release: system, auth, groups only. Same secrets as staging already set, PUSH_KEY included |

Done since the first release, on `main` and staging only: map with clustering and movable pins
(T16, T23), profile photos with moving and zooming in the circle (T17), name next to the photo,
backup report mail (T22), home-screen banner (T24), push notifications (T19), skeleton
placeholders (T25), account deletion (T18).

## 1. Owner: try it on staging with an iPhone

Nothing of this has been seen on a real iPhone yet; the browser tests run on Chromium.

1. Open https://staging.leseringe.de in Safari; the banner explains "Add to Home Screen". Add it.
2. Open the app from the home screen icon (not from Safari).
3. Me: change the name next to the photo; add a photo, move and zoom it in the circle.
4. Me → Notifications: switch on "Notifications on this device", allow, then "Send a test
   notification". It should arrive within seconds. Then, from a second account in the same
   group, start a book and react to one of your posts.
5. Map: pins show photos; tap a cluster, tap a book in its list: the map zooms to its pin.
6. Account deletion with a throwaway account only (sign up through a group link, then Me →
   Delete account).

Report anything odd; fixes go on `fix/...` branches.

## 2. T15: release check (after the revamp, T27 to T40)

The owner decided on 20 December 2026 that the revamp and its new features (requirements in
`docs/requirements/06-revamp.md`, look in `docs/design/mockup-revamp.html`) come before the release
check, so M1 moves past 1 January 2027.


NFR-PERF-001, NFR-SEC-020, NFR-UX-001. Claude prepares and runs what can run from here:

- Load test against staging (NFR-PERF-001: read the target figures in the requirement first).
- Security review of everything since 1.0.0: new routes (photos, notifications, account
  deletion, pins), outbound requests (push services), CSP and the service worker, secrets and
  logs. Also `npm audit`.
- With the owner: the iPhone test (section 1) and the 30-second add test (a book added in at
  most 30 seconds, NFR-UX-001), timed on the phone.

Set T15 to "done" only when all four pass.

## 3. Owner: release to production

Only the owner decides. On a clean, up-to-date `main`:

1. `npm run release` (runs all checks, picks the version from the commits; with the `feat:`
   commits since 1.0.0 this becomes 1.1.0, writes `CHANGELOG.md`, tags it).
2. `npm run deploy` (dumps the production database first, runs the new migrations, switches,
   checks health; rolls back by itself if the check fails).
3. Check https://leseringe.de/api/system/info: it should list system, audit, mail, auth, groups,
   notifications, books, map, photos.
4. Push notifications work there at once (PUSH_KEY exists).

## 4. Owner, whenever convenient

- Keep a copy of production's backup key in a password manager. Run it yourself in PowerShell,
  not through Claude: `npm run secrets -- show production BACKUP_KEY`. Without it, backups
  cannot be decrypted.
- Optional: sign-in with Google. It is off on both servers until a Google client exists; the
  steps are in `README.md` under "Sign-in and email" (client ID into the config,
  `npm run secrets -- set <target> GOOGLE_CLIENT_SECRET`).

## 5. Small follow-ups

- `README.md` says the development secrets start with `dev-` and are refused in production.
  The development `PUSH_KEY` cannot (it must be a base64 key), so it is not refused. Production
  has its own key, so this is harmless, but either the README or a check should say so.
- The browser tests for notifications stand in for the push service; the first real
  notification is the one in section 1.
- Local-only requirement texts updated today (not in git, by design): FR-NOTIF-001 (three kinds,
  switches), FR-ACC-001 (the owner's decisions), NFR-UX-002, NFR-UX-003, NFR-SEC-023, FR-MAP-006.
