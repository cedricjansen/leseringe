# Implementation tasks

Work top to bottom. Take the first task with status "todo" whose dependencies are "done". Where things stand and what the owner still has to do: `docs/next-steps.md`.
If it needs something only the owner can provide (account, key, credentials), ask, mark it "blocked" and go on.
A task is done when its requirements' criteria pass as automated tests, and its feature branch is merged into `main`.

## M1: by 1 January 2027

| Task | What | Requirements | Depends on | Status |
|---|---|---|---|---|
| T01 | Project setup: frontend, backend, module layout, lint boundaries, one test command, one local check command (CI once the repository has a remote), secret and dependency scans | NFR-CORE-TEST, NFR-CORE-EXT, NFR-EXT-001, NFR-ARCH-001, NFR-SEC-013, NFR-SEC-015, NFR-SEC-021, NFR-REL-001, NFR-REL-003, NFR-REL-005, NFR-CFG-001, NFR-CFG-002, NFR-CFG-003, NFR-CFG-004, NFR-CFG-005, NFR-CFG-006 | - | done |
| T02 | PostgreSQL, migrations, users, groups, memberships, roles, visibility | FR-GROUP-007, FR-GROUP-008, FR-RBAC-002, FR-RBAC-004, NFR-SEC-005 | T01 | done |
| T20 | Build, release and deploy commands for Uberspace, with staging, with health check and rollback; first deploy of the empty app. Needs the Uberspace account and SSH key | NFR-DEP-001, NFR-DEP-002, NFR-DEP-003, NFR-DEP-004, NFR-DEP-005, NFR-DEP-006, NFR-REL-006 | T02 | done |
| T03 | Request logging and audit log | NFR-LOG-001, NFR-LOG-002, NFR-LOG-003, NFR-LOG-004, NFR-LOG-005, NFR-CORE-AUDIT, NFR-SEC-012 | T02 | done |
| T04 | Security base: input schemas, permission check on every route, headers, CSP, no CORS, CSRF, rate limits | NFR-CORE-SEC, FR-RBAC-001, NFR-SEC-002, NFR-SEC-003, NFR-SEC-006, NFR-SEC-008, NFR-SEC-009, NFR-SEC-018 | T03 | done |
| T05 | App shell: tabs, light and dark, language files, PWA | NFR-UI-001, NFR-UI-002, NFR-UI-004, NFR-I18N-001, NFR-I18N-002, NFR-PLAT-002, NFR-PLAT-003, NFR-REL-002, NFR-REL-004 | T01 | done |
| T06 | Email and password sign-up and sign-in, one-time codes, reset, long sessions, encrypted email. Check how the library stores tokens; record a decision if it cannot hash them | FR-AUTH-001, FR-AUTH-002, FR-AUTH-003, FR-AUTH-007, FR-AUTH-010, NFR-SEC-001, NFR-SEC-007, NFR-SEC-016, NFR-SEC-017, NFR-EXT-002 | T04, T05 | done |
| T07 | Groups: create, switch, visibility, leave | FR-GROUP-001, FR-GROUP-002, FR-GROUP-003, FR-GROUP-005, FR-GROUP-006, FR-GROUP-012, FR-GROUP-013, FR-RBAC-003 | T06 | done |
| T08 | Invitation links: create, revoke, remove members, register only with a link | FR-AUTH-006, FR-AUTH-011, FR-RBAC-005, NFR-SEC-022 | T07 | done |
| T09 | Google and passkey | FR-AUTH-004, FR-AUTH-008 | T08 | done |
| T21 | Account settings on the Me screen: sign out, display name, password, passkeys | FR-ACC-002, FR-ACC-003, FR-ACC-004, FR-ACC-005 | T09 | done |
| T10 | Books: search, custom entry, ring choice, country | FR-BOOK-001, FR-BOOK-002, FR-BOOK-003, FR-BOOK-005, FR-BOOK-007, FR-RING-001, FR-MAP-005, NFR-SEC-004, NFR-SEC-011, NFR-SEC-019 | T07 | done |
| T11 | Finish, rating, review, edit, rings, seasons, profile | FR-BOOK-004, FR-BOOK-006, FR-BOOK-008, FR-RING-002, FR-RING-003, FR-RING-004, FR-SEASON-001, FR-SEASON-002, FR-PROF-001, NFR-UI-003 | T10 | done |
| T12 | Board timeline, group filter, status bar | FR-BOARD-001, FR-BOARD-003, FR-GROUP-004, FR-STATUS-001 | T11 | done |
| T13 | Reactions and who reacted | FR-BOARD-002, FR-BOARD-004, FR-BOARD-005 | T12 | done |
| T14 | Uberspace deployment: service, web backend, domain, mail, database dumps with restore test. Confirm encryption (NFR-SEC-017) and that the app port is not reachable directly | NFR-PLAT-001, NFR-SEC-009, NFR-SEC-014, NFR-COST-001 | T06 | done |
| T26 | Floating tab bar with round add button that shrinks on scroll; floating sheets, rounder cards (docs/design/mockup-floating.html) | NFR-UI-005, NFR-UI-006 | T25 | done |
| T27 | Revamp: one Liquid Glass material; floating glass navigation bar with back button and title on every screen below the tabs; scroll edge fade; press effect (docs/design/mockup-revamp.html) | NFR-UI-007, NFR-UI-008, NFR-UI-009, NFR-UI-013 | T26 | done |
| T28 | Revamp: new list style with title-case headers; lighter Activity where a start is a slim line and a finish a card; helpful icons in rows; emoji picker (common reactions, search, categories) in place of the text field | NFR-UI-010, NFR-UI-011, NFR-UX-007, FR-BOARD-006 | T27 | done |
| T29 | Revamp: "Reading now" attached to the tab bar like a mini player; the bar folds to one tab only while a book is read; with no book nothing floats, Add gets a dot and Me offers "What's next?"; emoji picker scrolls sideways without search | FR-STATUS-002, FR-STATUS-003, FR-BOARD-006 | T27 | done |
| T30 | Revamp: UX fixes: home-screen banner only on sign-in and Activity, no floating element covers a control, invitation as Share/Copy/QR, UX check of every screen | NFR-UX-004, NFR-UX-005, NFR-UX-006, NFR-UX-008 | T28, T29 | done |
| T31 | New password entered twice with show/hide and live checks (sign-up, reset, change) | FR-AUTH-012 | T27 | done |
| T32 | Me split into profile overview (counts, rings, covers) and a Settings screen (sign out and delete as red text without icons); Edit profile sheet; Group tab with the season together and members by name | FR-ACC-006, FR-ACC-007, FR-PROF-003, FR-PROF-004, NFR-UI-014 | T28 | done |
| T33 | Book page: details, group rating and reviews (following the group switcher), who reads it, one page per book (Read this too withdrawn); Appearance setting Light · Auto · Dark | FR-PAGE-001, FR-PAGE-002, FR-PAGE-003, FR-PAGE-004, FR-PAGE-007, NFR-UI-015 | T30 | done |
| T34 | Shop links on the book page (Amazon by language, Thalia, Hugendubel, genialokal.de, Google Books), opening outside the app | FR-PAGE-005 | T33 | done |
| T35 | Comments on Activity entries: threads expandable in place, one level of replies, edit and delete, reactions, gathered on the book page | FR-COMMENT-001, FR-COMMENT-002, FR-COMMENT-003, FR-COMMENT-004, FR-COMMENT-006, FR-COMMENT-007, NFR-SEC-004 | T33 | done |
| T48 | Pull to refresh: ring loader that follows the finger, a short vibration, the screen reloads its data | NFR-UX-009 | T35 | done |
| T42 | @mentions in comments: suggestions after @, stored by user ID, highlighted, notified | FR-COMMENT-008 | T35 | done |
| T36 | Notifications for comments on one's entries, replies and mentions, switchable | FR-COMMENT-005 | T42, T19 | done |
| T43 | "New since your last visit" divider and a dot on the Activity tab, seen state per account | FR-BOARD-007 | T28 | done |
| T44 | Milestone entries: first ring of a season, all five rings | FR-BOARD-008 | T35 | done |
| T45 | Bundled entries: 3 or more of the same kind by one person in a row | FR-BOARD-009 | T43 | done |
| T46 | Activity filter chips: All, Finished, Started, Mentions me | FR-BOARD-010 | T42 | done |
| T47 | Double-tap an entry for a ❤️ reaction | FR-BOARD-011 | T28 | done |
| T37 | Search: results while typing, ISBN and DOI, Open Library, Google Books and Crossref merged, retry and prefilled custom entry, group suggestions | FR-BOOK-009, FR-BOOK-010, FR-BOOK-011, FR-BOOK-012, FR-BOOK-014 | T30 | done |
| T38 | Barcode scan of the ISBN with the camera | FR-BOOK-013 | T37 | done |
| T39 | Map: glass cluster sheet with one swipeable card per person (dots, close; Zoom in here later dropped by the owner); map controls in one glass group, never covered | FR-MAP-007, FR-MAP-008, NFR-UI-012 | T30 | done |
| T40 | Spanish (Mexico) as a third language, for all screens including the new ones | NFR-I18N-003 | T32, T34, T36, T38, T39, T44, T45, T46, T47 | done |
| T15 | Release check: load test, security review (including comments, search services and shop links), iPhone test, 30-second add test | NFR-PERF-001, NFR-SEC-020, NFR-UX-001 | T21, T13, T14, T26, T31, T40, T47 | todo |

## M2: January 2027

| Task | What | Requirements | Depends on | Status |
|---|---|---|---|---|
| T16 | Full-screen map with clustering | FR-MAP-001, FR-MAP-002, FR-MAP-003, FR-MAP-004 | T12 | done |
| T17 | Profile photos (with moving and zooming in the circle) | FR-PROF-002, NFR-SEC-010 | T11 | done |
| T18 | Account deletion | FR-ACC-001 | T11 | done |
| T22 | Mail after each successful backup | NFR-SEC-023 | T14 | done |
| T23 | Move one's own pins within the chosen country | FR-MAP-006 | T16 | done |
| T24 | Banner that helps add the app to the home screen | NFR-UX-002 | T12 | done |
| T25 | Skeleton placeholders wherever content loads later | NFR-UX-003 | T16 | done |

## M3: later

| Task | What | Requirements | Depends on | Status |
|---|---|---|---|---|
| T41 | Change one's email address, confirmed by a code sent to the new address | FR-ACC-008 | T32 | done |
| T49 | Finish celebration: the book lands on the profile, its ring fills, a bigger moment for a milestone (look: docs/design/mockup-celebration-qr.html, B) | FR-PROF-005 | T44 | done |
| T50 | Group overview: the season as five isometric stacks of rings that drop in (look agreed with the owner: mockup G); group settings as a glass gear at the top right | FR-PROF-006 | T44 | done |
| T52 | Adding a book needs a country and a page count (asked only when the services give none, entered with a dial); missing page counts of earlier books looked up by the server | FR-BOOK-016, FR-BOOK-017, FR-STATS-002 | T37 | done |
| T53 | Group widgets below the members: scroll hint, reading now, pages, kilometres (look: docs/design/mockup-group-widgets.html) | FR-STATS-001, FR-STATS-002, FR-STATS-004, FR-STATS-006, FR-STATS-010, FR-STATS-011 | T50, T52 | done |
| T54 | Group widgets: journey map per person, unexplored regions | FR-STATS-003, FR-STATS-009 | T53 | done |
| T55 | Group widgets: top countries as a departure board, book tower with own drawings, passport | FR-STATS-005, FR-STATS-007, FR-STATS-008, FR-STATS-012 | T54 | done |
| T56 | Rings at the end of every page, written by the timeline's line on Activity; books of the tower standing up now and then (look: docs/design/mockup-rings-footer.html) | FR-STATS-013, NFR-UI-016, FR-BOARD-012 | T55 | done |
| T57 | Journey: kilometres count up as the plane travels; a button shows the shortest journey | FR-STATS-015 | T54, T55 | done |
| T58 | Kilometres compared with things in space, around them or straight there with a time-lapse (look: docs/design/mockup-space.html) | FR-STATS-014 | T53 | done |
| T59 | Invite button for group admins on the Group tab: a ticket with a QR code; the admin's device remembers the link (look: docs/design/mockup-celebration-qr.html) | FR-GROUP-014, FR-GROUP-015 | T30 | done |
| T60 | Adding a book always shows its page count, filled in when the services know it | FR-BOOK-017 | T52 | done |
| T61 | Reading list: kept on the server, "Up next" on the profile, its page with notes, filters, ticking off and "Pick for me", "For later" on the Add screen (look F: docs/design/mockup-reading-list.html) | FR-LIST-001, FR-LIST-003, FR-LIST-004, FR-LIST-005, FR-LIST-006, FR-LIST-007 | T60 | done |
| T62 | Bookmark in all agreed places; other people's lists on their profiles, who else wants to read a book (docs/design/mockup-reading-list-places.html) | FR-LIST-002, FR-LIST-008 | T61 | done |
| T63 | Every text reviewed for plain wording in all languages; Icelandic as a fourth language | NFR-I18N-004, NFR-I18N-005 | T40 | done |
| T64 | A tap on the season's rings on the Group tab drops them again | FR-PROF-006 | T50 | done |
| T65 | A tap on someone's photo opens their profile, everywhere but on the map's pins | FR-PROF-007 | T62 | done |
| T66 | Photograph a book's cover when the services have none | FR-BOOK-018 | T65 | done |
| T67 | A book's page shows one shared conversation instead of one comment box per reader | FR-COMMENT-003 | T66 | done |
| T68 | The bars step aside while writing a comment; replies as threads with arrow and quote; long reviews with "Read more"; notification kinds short and indented | NFR-UX-010, FR-COMMENT-009, FR-BOOK-019, NFR-UI-018 | T67 | done |
| T51 | Proposed: scan a book's front and back to create its entry, with a trace-and-morph animation; photos thrown away; service still to be chosen by the owner (mockup first, after the M1 release) | FR-BOOK-015 | T38, T15 | proposed |
| T19 | Push notifications: started, finished, reactions; switched on per device, chosen per person | FR-NOTIF-001 | T12 | done |
