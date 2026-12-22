# AI usage and review log

Keep this history in the README for submission. Distinguish automated
tests from personal review. Never record credentials or real user data.

## Existing implementation

- 21 Dec 2026 — Codex helped plan the implementation, wrote the first TypeScript
  rules, example, documentation and unit tests, and ran the local checks.
- 21 Dec 2026 — Codex inspected the supplied v1 data, added the loader and
  distance-based search, and ran the catalogue checks.
- 21 Dec 2026 — Codex audited the local commerce code and dataset. In Phase
  0.1, Codex wrote regression tests before fixing allergen matching, search
  validation and zero-price quotes, then ran the tests and demos.
- 21 Dec 2026 — In Phase 1A, Codex integrated the Next.js App Router, strict
  TypeScript, Tailwind and ESLint, built the search UI and endpoint, generated
  illustrative food photos, added API tests and checked the app in Chrome.
- 21 Dec 2026 — In Phase 1B.1, Codex configured Prisma 7 and the Neon
  adapter, added the read-only connection check and verified both endpoints
  on Node 26.13.0 and Node 24.24.0. No tables or migrations were created.
- 21 Dec 2026 — Codex traced the Effect advisory to Prisma's config package,
  scoped an npm override to that dependency and updated the lockfile.
- 21 Dec 2026 — In Phase 1B.2, Codex designed ten Prisma models, generated
  the create-only migration using local PostgreSQL 17.12, added integrity
  checks and tested the SQL with synthetic rows in a disposable in-memory
  database. The test transaction was rolled back. Neon was not migrated.
- 21 Dec 2026 — In Phase 1B.3, Codex deployed the committed migration to
  development Neon, checked the schema, added seed and verification scripts
  and five offline tests, then verified both imports. The second changed
  zero rows. Codex also checked updates and rollback in an in-memory database.
- 21 Dec 2026 — In Phase 1B.4, Codex connected search to the pooled Prisma
  client, added offline regressions and a live comparison command, and checked
  11 searches against the JSON reference. Codex verified the homepage in
  Chrome using an isolated build without raw files, including the missing
  database configuration error state.
- 22 Dec 2026 — Integrated the v0 food discovery redesign as the starting
  point for Day 2. Codex wrote the account, profile, evaluation token and
  six-city search changes and added authentication and catalogue tests.

## 22 December · Setup for the revised schedule

- Codex compared the guide with the portal brief and local patch, preserved
  the Next.js instructions and added the contract and execution checklist.
  In an isolated copy, 45 unit and API tests and 27 catalogue tests passed.
  TypeScript and ESLint passed. The participant's Windows checkout, live
  Neon branch and production URL were not tested during this setup.
- The guide's example lifecycle omitted ACCEPTED. The portal requires it.
  The existing patch issues evaluation credentials, while registered users
  still need personal MCP tokens. Profile GET and a maximum ETA are pending.
- Owner review is pending. Record the decisions here after review.

## Entry format for subsequent steps

Use one dated entry per working step. Include what AI changed, the
specific evidence checked, an actual correction or rejection if one
occurred, and what remains to be verified. Keep each entry short.
