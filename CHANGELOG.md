# Changelog

All released versions, newest first. Written by `npm run release` (NFR-REL-003, NFR-REL-006).

## 1.7.3 (2026-12-22)

### Fixes

- no dark slivers on the zoomed-out map

## 1.7.2 (2026-12-22)

### Fixes

- the map's credits stay inside their bubble

## 1.7.1 (2026-12-22)

### Fixes

- "Reading now" on the Group tab scrolls sideways only

## 1.7.0 (2026-12-22)

### Features

- replies as threads, room for writing, and long reviews that open

### Fixes

- threads are joined by lines alone, in smaller steps
- a reply's arrow starts at the photo it answers, in less space

## 1.6.0 (2026-12-22)

### Features

- one shared conversation on a book's page
- photograph a book's cover, straightened between four corners
- a tap on someone's photo opens their profile
- change one's email address, confirmed by a code sent to the new one

### Fixes

- a clear way to one's photo, no blank app, and long texts that fit
- every screen on the way back stays as it was left

## 1.5.0 (2026-12-22)

### Features

- plainer texts in every language, and Icelandic
- a tap on the season's rings drops them again
- a bookmark puts a book on the reading list from everywhere books are shown
- a reading list, with "Up next" on the profile and "For later" when adding a book
- adding a book always shows its page count, filled in when known

### Fixes

- buttons, fields and sheets look and behave alike on every screen
- more space between a book, its note and the buttons below
- after a scan, reading the book now is the main button and saving it for later the second
- the group page's animations take turns and no longer draw the map and planets anew for every frame
- the reading list keeps the order of adding, whatever the clock does
- an ISBN is looked up again when a book service did not answer, and Google Books can have its own key

## 1.4.1 (2026-12-22)

### Fixes

- the kilometres widget counts the group's one journey, as its map does

## 1.4.0 (2026-12-22)

### Features

- group admins invite with a QR code on a ticket, remembered on their device
- a finished book is celebrated: its ring spins into place with confetti
- the kilometres travel through space, around planets or straight there with a time-lapse
- the journey counts its kilometres and can show the shortest way
- the timeline writes the five rings, pages end in grey rings, and books that stand up now and then
- departure board, book tower, passport and the shortest route for the group
- a reading journey on a dotted world map, and the regions still unexplored
- group widgets below the members: reading now, pages and kilometres
- a book needs a country and its pages, entered with a dial when unknown

### Fixes

- the comment field's hint stays on one line; a round send arrow, and the field grows with the words
- the celebration's own scrolling leaves the tab bar as it is
- a small button for the shortest journey, so the map stays the main thing
- a button offers the shortest journey instead of a switch
- solid rings at the end of the timeline, without gaps or crossing lines

## 1.3.0 (2026-12-21)

### Features

- the group's season as isometric stacks of falling rings; settings as a glass gear (T50)
- map cluster sheet with a card per person, controls in one glass group (T39)
- scan a book's barcode with the camera from the search bar (T38)
- search while typing, ISBN and DOI, merged services, glass search field (T37)
- double-tap an Activity entry for a heart reaction (T47)
- sample data for trying Activity on staging
- Activity filter chips All, Finished, Started, Mentions me (T46)
- bundle 3 or more entries of one kind by one person in a row (T45)

### Fixes

- slimmer rings, a lighter hole, and falls simulated with real physics
- a map card shows at most four books, then "+N more"
- compact map sheet cards with book titles, no "Zoom in here"
- the map sheet sits just above the tab bar when no book is being read
- "Start a book" on an empty Activity as a Liquid Glass capsule
- filter chips clear of the group switcher; "Show everything" as a glass capsule
- ship the sample data script with releases, locked to staging

## 1.2.0 (2026-12-20)

### Features

- Spanish (Mexico) as a third language: every screen, mails and notifications, Mexican dates and numbers (T40)
- milestone entries: a ring's first book of the season and all five rings, as full-width achievement bands (T44)
- "New since your last visit" on Activity, and a dot on its tab while others have news (T43)
- notifications for comments on one's entries, replies and mentions, each switchable (T36)
- @mentions in comments: people offered after @, stored by user ID, highlighted, opening the profile (T42)
- pull to refresh: the rings draw in as the screen is pulled, a short nudge, the screens reload their data (T48)
- comments on Activity entries, opened in place, with replies, reactions, edit and delete, gathered on the book page (T35)
- shop links on the book page: Amazon in the user's store, Thalia, Hugendubel, genialokal.de, Google Books (T34)
- the appearance switch shows sun, half circle and moon (T33)
- a page for every book with the group's stars, reviews and readers, Read this too, and a Light · Auto · Dark setting (T33)
- Me as profile overview with Edit profile, a Settings screen, red sign-out and delete rows, the group's season together (T32)
- new password entered twice with show/hide, a live 12-character tick and a mismatch hint (T31)
- compact home-screen banner on sign-in and Activity only, invitation as Share/Copy/QR, nothing floats over a control (T30)
- "Reading now" attached to the tab bar, "What's next?" when nothing is read, sideways emoji picker (T29)
- lighter Activity, list style, row icons and an emoji picker in place of the text field (T28)
- glass navigation bar on screens below the tabs, one glass material, edge fade and press effect (T27)
- floating tab bar and modern sheets and cards (T26)

### Fixes

- map pins follow a book's state, and a book page opened from the map scrolls
- milestones take reactions but no comments
- achievements only for the first ring, the third and all five, and about the rings only, not the book
- the comment bubble sits in the middle of its button, in line with reactions; a milestone's shine covers the whole band
- the comment field takes the row again; Send is only as wide as its word
- book page: room above the subjects; a long name behind shows as "Back" (T33)
- book details load once and stay, with skeleton shapes meanwhile; no "Read this too" (T33)
- seven common reactions on one line, no books emoji; profile test expects "What's next?" (T29)
- blur behind the map's group switcher and zoom buttons in every browser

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
