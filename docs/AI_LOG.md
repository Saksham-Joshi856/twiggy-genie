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
- Saksham pushed the setup and account changes, then approved Phase 2.1B.1.
  He reported 11 matching database searches on port 3001.

## 22 December · Phase 2.1B.1 · Personal tokens and stale searches

- 22 Dec 2026 — Codex implemented personal token management and fixed
  signed-in searches becoming guest searches after logout in another tab.
  All 49 unit/API and 27 data tests passed, along with typecheck, lint and
  build. Chromium against disposable PostgreSQL verified revocation, owner
  isolation and a 401 followed by successful sign-in and search.
- 22 Dec 2026 — Saksham applied the token migration to the Neon development
  branch and verified all 3,000 dishes. On Windows, all 76 tests, typecheck,
  lint and the production build passed. Two authenticated searches returned
  285 matches for one serving and 104 for two. Both stayed within the saved
  budget and passed the diet, declared peanut, ETA and price checks.
  Reusing a revoked token returned HTTP 401. After sign-out in another tab,
  the original tab cleared its results and prompted for sign-in. Verification
  on a public deployment is pending.
- The original stale-tab regression returned 200 after sign-out. Codex
  added a browser view marker and explicit saved tags, plus token creation,
  listing and revocation. A 30-day personal token is independent of logout.
- The new migration ran on disposable PostgreSQL with fresh and existing
  credentials. The production build authenticated both legacy credential
  types. The browser checks used synthetic accounts and the v1 catalogue.
- The first Windows request had no bearer header, so it returned 469 guest
  results. A later connection failure produced no results to check. The
  rerun verified the session and required a successful, nonempty response
  before comparing dish IDs with the supplied catalogue. These are search
  checks. Agent evaluation against the supplied intents is still pending.

### Files in this step

| File | Purpose |
| --- | --- |
| `prisma/schema.prisma` | Declare token kind and display label |
| `prisma/migrations/20261222090000_access_token_kind/migration.sql` | Backfill existing credentials by account type |
| `src/auth/credentials.ts` | Select prefix and lifetime for each credential |
| `src/auth/store.ts` | Define typed lookup and token management operations |
| `src/lib/accounts.ts` | Limit database operations to the right owner and credential kind |
| `src/auth/handlers.ts` | Verify identity, check the view marker and handle token requests |
| `src/app/api/auth/[action]/route.ts` | Route GET, POST and DELETE for personal tokens |
| `src/app/account.tsx` | Show token settings and handle sign-in recovery |
| `src/app/personal-tokens.tsx` | Name, display once, copy, list and revoke personal tokens |
| `src/app/globals.css` | Style the token panel and hidden profile form |
| `src/app/dish-search.tsx` | Send the view marker and saved allergens, clear stale results |
| `test/account.test.ts` | Cover stale tabs, expiry, credential types and account isolation |
| `README.md` | Document upgrades and token usage |
| `ARCHITECTURE.md` | Explain identity and search decisions |
| `docs/EXECUTION.md` | Update the review checkpoint |
| `docs/AI_LOG.md` | Record work, tests and pending verification |

## Entry format for subsequent steps

Use one dated entry per working step. Include what AI changed, the
specific evidence checked, an actual correction or rejection if one
occurred, and what remains to be verified. Keep each entry short.
