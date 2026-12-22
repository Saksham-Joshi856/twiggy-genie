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

## 22 December · Phase 2.1B.2 · Passwords and demo accounts

- 22 Dec 2026 — Codex added Argon2id for new registrations and a one-time
  upgrade for successful scrypt logins. Two new tests failed before the
  change. All 58 unit/API and 27 catalogue tests then passed, along with
  typecheck, lint and build. On disposable PostgreSQL, the explicit seed
  created both demo accounts, skipped both on a repeat run and refused
  an email collision. Each account returned its own filtered results.
- 22 Dec 2026 — Saksham ran all 85 tests, typecheck, lint and the production
  build successfully on Windows. The first seed on the development branch
  of Neon created two accounts. The second found both and created none.
  He signed in to the accounts in separate normal and incognito windows.
  Public deployment and live verification are pending.
- A failed legacy login left the hash unchanged. A valid login upgraded
  it once and the next login kept the new hash. Editing one public demo
  profile left the other unchanged. The seed preview and mismatched-target
  check created no users.
- With the production build and an isolated PostgreSQL database, Chromium
  checked the demo notice at 390 px, registration, sign-in, token revocation
  and the expired-tab recovery flow. Those tests used only local data.
- Proposed commit — “Upgrade passwords on sign-in and add two demo accounts”.

### Files in this step

| File | Purpose |
| --- | --- |
| `src/auth/credentials.ts` | Hash new passwords and verify current and older formats |
| `src/auth/handlers.ts` | Decide when to upgrade, reserve demo emails and flag shared accounts |
| `src/auth/store.ts` | Describe the conditional login write |
| `src/lib/accounts.ts` | Save any upgrade and create the session together |
| `src/auth/demo.ts` | Define the two reserved account identities |
| `src/app/account.tsx` | Warn demo users that their changes are shared |
| `scripts/demo-accounts.ts` | Define synthetic credentials, target validation and collision checks |
| `scripts/seed-demo.ts` | Preview the target or create missing accounts in a transaction |
| `test/account.test.ts` | Cover login upgrades, failed logins, races and reserved emails |
| `test/password.test.ts` | Check salts, Unicode and invalid records |
| `test/demo-accounts.test.ts` | Check fixture data, seed selection and target matching |
| `package.json` | Add the explicit seed command and the minimum Node version |
| `package-lock.json` | Match the root Node version requirement |
| `README.md` | Document demo logins and setup |
| `ARCHITECTURE.md` | Explain upgrades and shared demo identity |
| `docs/EXECUTION.md` | Record the next review checkpoint |
| `docs/AI_LOG.md` | Document the work and checks |

## 22 December · Phase 2.2 · Profile and delivery limits

- Saksham pushed the password and demo login changes in `e72a713`.
- Codex added authenticated reads, refreshed profile settings on open,
  saved a maximum delivery time and used it in search and cart quotes.
  Four new tests failed on the previous code. A 31-minute quote had passed
  even with a 30-minute saved limit. The quote now checks both deadlines.
- A local PostgreSQL test applied all three migrations to a fresh database
  and found no pending migrations on the next run. An upgrade with existing
  users preserved budgets, allergen tags and credentials. SQL rejected
  delivery limits of 0 and 1,441.
- A Chromium check waited for a dish card at ₹215 and 25 minutes.
  The Pune fixture had zero eligible dishes at that price. Codex changed
  the test budget to ₹450 so the check could examine actual matches.
- 22 Dec 2026 — Codex implemented profile reads and saved delivery limits.
  All 65 unit/API tests and 27 catalogue checks passed along with Prisma
  validation and generation, typecheck, lint and build. The development
  server returned 401 for a profile read without credentials.
- The production build passed 11 search comparisons against disposable
  PostgreSQL. A personal token asking for a wider diet, ₹1,400 and 60 minutes
  returned the same 46 dishes as the saved Pune profile at ₹450 and 25 minutes.
  Reducing the time to 20 minutes left 18. Chromium verified a profile edit,
  reset, reload, a retry after a failed read and sign-in recovery across tabs.
  These local results still need Windows, development Neon and live checks.
- Proposed commit — “Save delivery limits in profiles and enforce them in search and cart quotes”.

### Files in this step

| File | Purpose |
| --- | --- |
| `prisma/schema.prisma` | Map the optional delivery limit in minutes |
| `prisma/migrations/20261222164000_profile_delivery_limit/migration.sql` | Add the range check and initialize registered accounts |
| `scripts/demo-accounts.ts` | Give newly seeded accounts the same default |
| `src/lib/accounts.ts` | Load the limit and detect incomplete registered profiles |
| `src/auth/handlers.ts` | Return the owner's profile and preserve the limit on older forms |
| `src/app/api/profile/route.ts` | Connect GET to the account handler |
| `src/commerce/food.ts` | Carry the time limit in the shared profile type |
| `src/commerce/preferences.ts` | Parse and validate whole minutes and distinguish evaluation profiles |
| `src/commerce/quote.ts` | Enforce the tighter time limit after prep and travel |
| `src/app/api/search/handler.ts` | Apply stored defaults and combine request restrictions |
| `src/app/account.tsx` | Refresh settings on open and edit the delivery time |
| `src/app/dish-search.tsx` | Respect saved minutes on load, reset and quick searches |
| `test/account.test.ts` | Check ownership, validation, defaults, search, token reads and failure handling |
| `test/quote.test.ts` | Check a slower second item against the saved limit |
| `README.md` | Explain migration, API fields, local checks and test results |
| `ARCHITECTURE.md` | Explain account permissions and time enforcement |
| `docs/EXECUTION.md` | Record the current review checkpoint |
| `docs/AI_LOG.md` | Record assistance, verification and remaining work |

## 22 December · Phase 2.2 · Search result counts

- Saksham applied the profile migration to development Neon. He verified
  both connections, the catalogue, 92 tests, typecheck, lint and build on
  Windows. He observed fewer matches at 25 minutes and found the total hard
  to see. The original count used an 11px badge.
- 22 Dec 2026 — Codex replaced the small count badge with a plain-language
  summary and added a button to reveal 12 more dishes. All 68 unit/API
  tests, 27 catalogue checks, typecheck, lint and build passed locally.
  Chromium with disposable PostgreSQL showed 285, 46 and 18 matches at
  60, 25 and 20 minutes. Expanding and sorting made no extra search request.
  The checks included phone widths of 320 and 390 px, reset, sign-out,
  one match and no matches. Windows and live UI verification remain pending.
- Proposed commit — “Show the total number of matches and load 12 dishes at a time”.

| File | Purpose |
| --- | --- |
| `src/app/dish-results.ts` | Sort all matches and calculate the visible rows and totals |
| `src/app/dish-search.tsx` | Display the count, reveal more cards and reset when results change |
| `src/app/dish-cards.tsx` | Render the selected rows in order |
| `src/app/globals.css` | Style the result summary and button on wide and narrow screens |
| `test/dish-results.test.ts` | Cover sorting, empty and single results, and a partial final batch |
| `README.md` | Document the browsing behavior and verification |
| `docs/AI_LOG.md` | Record the participant's observations and local checks |

## Entry format for subsequent steps

Use one dated entry per working step. Include what AI changed, the
specific evidence checked, an actual correction or rejection if one
occurred, and what remains to be verified. Keep each entry short.
