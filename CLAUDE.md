# Olympic Reading

A private reading challenge web app. Requirements: `docs/requirements/`. Tasks: `docs/tasks.md`.
Look and behaviour: `docs/design/mockup.html` (a mockup, not production code).

## Working rules

- Work on one task from `docs/tasks.md` at a time, in order. Set its status to "done" when finished.
- Write the tests with the code and name the requirement ID in each test.
- Every change meets `docs/requirements/00-core.md`.
- Each feature is a module registered in code and switched in `config/app.yaml` (NFR-CFG-001 to 005). Pin dependencies exactly.
- Never log personal data or secrets. Never write your own cryptography or sign-in logic.
- If a requirement is unclear, contradictory or missing, ask the owner. Do not invent scope.
- Items marked "Proposed" need the owner's approval before they are built.
- Commit after each task.

## Branches

- `main` is always working and releasable. Never commit to it directly.
- One branch per task, from up-to-date `main`: `feature/T06-email-sign-in`. Use `fix/...` for bugs and `docs/...` for documentation.
- Merge into `main` only when all tests pass, with `git merge --no-ff`, then delete the branch.
- Release tags are set on `main`.
- Releases are numbered x.y.z-hash (see NFR-REL-001), tagged and added to `CHANGELOG.md`. The owner decides when to release; deploy to production only with `npm run deploy`.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `!` for breaking), because the version is derived from them.
- The release command may commit the version and changelog on `main`; nothing else may.
