# Changelog

All released versions, newest first. Written by `npm run release` (NFR-REL-003, NFR-REL-006).

## 1.0.0 (2026-12-13)

### Features

- release and deploy commands with staging, health check and rollback (T20)
- PostgreSQL with migrations, users, groups, memberships and roles (T02)
- project setup with module registry, config, checks and tests (T01)

### Fixes

- read the database password through the app, not the driver's deprecated lookup
