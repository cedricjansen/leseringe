# Changelog

All released versions, newest first. Written by `npm run release` (NFR-REL-003, NFR-REL-006).

## 1.1.0 (2026-12-14)

### Features

- delete one's own account (T18)
- skeleton placeholders wherever content loads later (T25)
- push notifications for started and finished books and for reactions (T19)
- move and zoom a new profile photo in its circle
- banner that helps add the app to the home screen (T24)
- profile photos, shown wherever a person appears (T17)
- move one's own pins within the book's country (T23)
- mail the owner a short report after each successful backup (T22)
- world map with ring colours and clustered pins (T16)
- start backups with the release, show secrets, document restore (T14)
- nightly encrypted backups with a restore test (T14)
- reactions on activity entries and who reacted (T13)
- activity timeline, group filter and status bar (T12)
- finish books, rings, seasons and profiles (T11)
- faster book search with a ring-shaped loading spinner (T10)
- filterable country list grouped by ring, with flags (T10)
- add books with search, own entry, ring and country (T10)
- account settings on the Me screen (T21)
- sign-in with Google and passkeys (T09)
- invitation links, member removal, sign-up only with a link (T08)
- groups: create, switch, rename, visibility, leave and delete (T07)
- wait 120 seconds between codes, and tell existing accounts by mail
- enter the emailed code in six boxes that fill and submit by themselves
- email sign-up and sign-in with codes, password reset and configurable mail templates (T06)
- app shell with tab bar, light and dark mode, language files and home screen install (T05)
- security base with permissions, input schemas, headers, CSRF and rate limits (T04)
- request logging and append-only audit log (T03)

### Fixes

- change one's name right next to the profile photo
- larger map pins, and a book picked from a cluster's list zooms to its pin
- show a moved pin at once, keep map panels readable and the credit visible
- confirm in the app, so revoking and new links work on iPhone
- long words wrap in the main area again
- choosing a country by tap on the iPhone
- one invitation link per group, and tests that wait for the code boxes
- make browser tests reliable under load, and load group details once
- create a group with a + button beside the switcher
- animate page changes as on the iPhone
- group sheet covers the whole screen, settings as iOS-style rows, app named Leseringe
- name the app Leseringe in emails
- include environment overrides and mail texts in releases
- leave empty field names out of validation errors
- match domain and database names exactly in the server setup

## 1.0.0 (2026-12-13)

### Features

- release and deploy commands with staging, health check and rollback (T20)
- PostgreSQL with migrations, users, groups, memberships and roles (T02)
- project setup with module registry, config, checks and tests (T01)

### Fixes

- read the database password through the app, not the driver's deprecated lookup
