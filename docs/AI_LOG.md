# AI usage and review log

This is the engineering record for Twiggy Genie, India AI Open Challenge, AI Engineer Build Round 2. The detailed entries below retain what was known at each step. A statement that work “remained” in an earlier entry describes that date, not the final state. The [brief](BRIEF.md), [execution guide](EXECUTION.md), [README](../README.md), [architecture](../ARCHITECTURE.md), [evaluation report](EVALUATION.md), Git history, and preserved artifacts provide the current cross-checks.

**Evidence rule:** Git identifies commit authors. It cannot establish who typed each line. The log distinguishes automated tests, mocked providers, live calls, hosted browser actions and Saksham's checks. The [evaluation report](EVALUATION.md) includes per-intent results, hosted observations and original file hashes. Raw evidence stays local.

## AI tools and human responsibility

| Tool or role | Supported use | Evidence boundary |
| --- | --- | --- |
| Codex | Early planning, TypeScript commerce/auth/data work, tests, debugging and documentation; Phase 6.1–6.3 documentation assistance | The original entries below identify Codex on the dated tasks. Do not infer that it authored every later commit. |
| v0 | Discovery homepage redesign and visual starting point | Git commit `058636a` is authored by v0 and was merged in `835c260`. This is UI generation evidence, not proof of later v0 work. |
| Freebuff | Named coding agent for restaurant/MCP services, OpenRouter adapter, orchestration, SSE, approvals and Genie frontend | The original Phase 3.2–4.7 entries name Freebuff. |
| Antigravity | MCP foundation and Phase 4.8 production integration/audit and diagnostic work | Named in Phase 3.1 and 4.8 entries. |
| OpenRouter free model | Runtime Genie reasoning and native tool-call proposals; recorded model: `nvidia/nemotron-3.5-super-vl:free` | Application provider and live evaluation evidence. This is runtime behavior, not a coding agent. |

The project owner, Saksham, set the problem and phase scope, selected the accepted architecture and v0 starting design, reviewed proposed work and test evidence, and controlled Git commits and deployment. The historical log records him applying verified Neon migrations, checking demo accounts and browser flows, managing Vercel configuration, and authorizing simulated hosted checkout actions. The later task requests state that Phases 6.1, 6.2 and 6.3 were reviewed and accepted. These facts do **not** establish that he manually wrote the code or operated every evaluation command. The [checkpoint audit](EVALUATION.md#11-infrastructure-failure-analysis) explicitly leaves the operator of four PowerShell resume invocations unknown. Final submission decisions remain his.

## Controlled development workflow and prompts

The recorded working loop was: read the brief and current code → define one phase and its acceptance check → give a coding agent a bounded task → inspect its changes and report → run offline and, when authorized, local or hosted checks → correct observed defects → have Saksham review the step → commit or deploy only under his direction. Some entries record checks before the owner review, so this is a workflow pattern, not a claim that every phase used the exact same order. Separate phases and file boundaries kept a cart fix, MCP endpoint, chat change, deployment action, and evaluation artifact from being silently combined.

The tracked [AGENTS.md](../AGENTS.md) is a persistent instruction source, **not** a transcript of every historical prompt. Representative verbatim excerpts are “Work on one task at a time” and “Never invent results, approvals or past work.” It also requires preserving local edits, keeping money in integer paise, using shared commerce services, protecting credentials, reviewing migration targets, and stopping for human review. The Phase 6.3 request expressly permits only this log to change and forbids live evaluation, orders, commits and deployment. These examples show scope, acceptance, test, stop, and authorization constraints; no missing historical prompt is reconstructed here.

## Chronology at a glance

| Date and phase | Outcome and documented AI assistance | Commit or evidence |
| --- | --- | --- |
| 21 Dec · foundation and catalogue | Codex assisted with initial food rules, official v1 loader, search, tests and Prisma/Neon setup; v0 redesigned the discovery page. | `c672c7f`–`9551b2a`; v0 `058636a`, merge `835c260` |
| 22–23 Dec · accounts, cart, orders | Codex-assisted account/profile work, owner-scoped cart, frozen preview, idempotent placement and order simulator; Saksham's local and hosted checks are recorded below. | `f7982e0`–`7e9444a` |
| 23–24 Dec · remote MCP | Antigravity built the foundation; Freebuff implemented commerce-backed tools and hardening. Eight tools and remote smoke checks followed. | `3dddba7`–`8c963c6` |
| 24–25 Dec · LLM and Genie | Freebuff's recorded work covers OpenRouter, controlled tools, SSE, approvals and frontend; the preserved Phase 4.2–4.3 entries record AI changes without naming a specific agent. Antigravity's Phase 4.8 work records production integration and diagnostics. | `2cec44a`–`e396433` |
| 25–26 Dec · evaluation implementation | Runner, evaluator authentication fix, checkpoint/resume, response evidence and confirmed-violation accounting were added. The original entries stop at the runner; continuation is appended below. | `3b2380a`, `ba023d1`, `636d229`, `7abb111`, `e1ef103` |
| 26 Dec · live evaluation and evidence | The primary run covered 25 intents. A separate run recovered IDs 9 and 10. The hosted browser exercise included one approved simulated order. | [Primary results](EVALUATION.md#8-complete-25-intent-results-table), [recovery](EVALUATION.md#13-recovery-results), [hosted workflow](EVALUATION.md#17-hosted-end-to-end-verification) |
| 26 Dec · documentation and validation | Saksham reviewed Phases 6.1–6.3. Phase 6.4A validated the frozen application. Phase 6.4B prepared the public documents. | [Validation](EVALUATION.md#18-automated-test-evidence), [dependency review](../ARCHITECTURE.md#dependency-review) |

## Engineering decisions and rationale

“Recorded” means the brief, tracked instructions, phase entry, code or artifact documents the decision. “Review synthesis” is a present explanation of an implemented choice, not a claimed historical quotation from the owner.

| Decision | Rationale and status |
| --- | --- |
| Shared deterministic commerce services | Recorded: search, cart, REST and MCP reuse `foodConflict`, `quoteCart` and checkout policy so model wording cannot decide price, diet, declared-allergen or ETA eligibility. |
| Remote MCP | Recorded in the challenge contract and phases: external clients and Genie use the same eight authenticated tools; the LLM gets no direct database connection. |
| Integer paise | Recorded: parse rupees at input, then preserve exact strict “under” versus inclusive “up to” boundaries. |
| Persistent conversation constraints | Recorded: follow-up turns retain temporary restrictions in a versioned conversation; saved profile limits can only be tightened by chat. Visible browser transcript still resets on reload. |
| Short-lived delegated credentials | Recorded: Genie mints owner-bound MCP credentials for individual requests and revokes them afterward; expiration backs up cleanup. |
| Separate approval endpoints | Recorded: the model cannot call placement/cancellation through normal chat. A web-session action checks owner, Origin, preview and stage before the server calls MCP. |
| Double approval above Rs. 2,000 | Required by the brief and implemented with a separate second action; exactly Rs. 2,000 needs one approval. |
| Idempotent placement | Recorded: stable key, consumed preview and owner/cart rechecks prevent a repeated approval from creating a second order. |
| Tool and request limits | Recorded: bounded tool rounds, provider/MCP timeouts and chat deadline contain cost and stalled requests; free-tier limits remain an availability constraint. |
| Validated assistant final response | Recorded after a malformed live response: unusable structured text falls back to a summary of validated tool results, without a new LLM call or mutation retry. |
| Fixed-25 evaluation | Recorded: deterministic intent IDs 1–25 create a stable primary denominator. The official 13/25 result is preserved. |
| Separate blocked-case recovery | Recorded: recovery used its own directory for IDs 9 and 10, leaving the primary six blocked results unchanged. |
| Final code freeze | Current owner direction: documentation phases do not change app code, prompts, validators, environment or evidence. This is a review safeguard, not a historical implementation claim. |

## Debugging and evidence case studies

1. **Evaluation identity and delegated MCP auth.** Problem: the evaluator's chat delegated a personal-kind MCP credential, but the database resolver allowed that kind only for registered accounts. Investigation: `ba023d1` changed the account-kind predicate while retaining token-kind, expiry and owner checks. Decision/correction: allow a personal delegated credential for either registered or evaluation users, and keep evaluation-kind credentials scoped to evaluation users. Evidence: six focused MCP-auth regressions cover success, expiry, revocation, foreign ownership, invalid token and normal-user compatibility. The record does not establish who typed the fix.
2. **Malformed replies and placeholder search values.** Problem: a model emitted placeholder `None` search filters and later an incomplete `{"reply":` fragment. Investigation: the Phase 4.8 notes trace the filters and final response through orchestration, provider parsing, persistence and SSE. Correction: `69d9c1f` filters placeholder optional search text; `e396433` adds final-response validation, deterministic fallback and spice interpretation with regressions. Evidence is local/live workflow plus tests; the older Phase 4.8 hosted `MCP_CONNECTION_FAILED` note describes that point in time, not the later hosted demonstration.
3. **Evaluation observability.** Problem: missing reply, finish-reason and tool evidence could turn an unverifiable answer into an apparent success, while usage coverage was partial. Correction: `636d229` and `e1ef103` add result fields, checkpoint/resume checks and separate confirmed violations from missing evidence. Evidence: evaluation tests and the primary report's five guardrail validation failures with **zero confirmed** violations. Missing evidence remains a failure; this is not 100% safety compliance.
4. **Rate limits, checkpoints and timeout.** Problem: the primary run had five `LLM_RATE_LIMITED` cases and intent 21 timed out. The [checkpoint audit](EVALUATION.md#11-infrastructure-failure-analysis) found four separate PowerShell `--resume` invocations that each advanced one blocked case; their operator is unknown. Decision/mitigation: preserve the available snapshots and completed primary archive, stop on blocked calls per invocation, then recover only IDs 9 and 10 in a separate directory with pacing and a two-chat-request budget. Evidence: two recovery passes and four unresolved blocked IDs. The root cause of intent 21's client timeout remains unknown.
5. **Hosted checkout and late cancellation.** Problem to verify: whether a cart's stricter limit survives reload, and whether explicit approval prevents premature orders. The [hosted record](EVALUATION.md#17-hosted-end-to-end-verification) shows Rs. 500 saved budget versus effective Rs. 299.99, a persisted Rs. 272 cart, zero orders before approval, and exactly one simulated order after an owner-authorized click. The visible chat reset on reload. Tracking reached delivered; cancellation returned `TOO_LATE_TO_CANCEL`. This verifies a refusal after the cutoff, not successful hosted cancellation or hosted approval replay.

## Validation, evaluation and responsible use

In Phase 6.4A, **358 application tests and 27 official-data checks passed (385 total)**. The 27 checks require the organizer's local files. The full typecheck, lint and production build passed. The earlier route-generation `EPERM` is documented below with the successful remediation. The [dependency audit](../ARCHITECTURE.md#dependency-review) still reports two high-severity entries for a single `mysql2` advisory.

Automated success is separate from model performance. The [provisional evaluation report](EVALUATION.md) records the primary **25 attempted / 13 passed / 6 failed / 6 blocked = 52% official success**. Recovery attempted two blocked cases and passed both; the supplementary view is **15 passed / 6 failed / 4 unresolved blocked = 60%**. Unresolved IDs are **11, 12, 13 and 21**. Twelve of 25 primary cases lack provider usage data. No confirmed safety violation was observed, but five guardrail-checked intents failed for missing evidence and blocked cases offer no compliance proof. The [recorded hashes](EVALUATION.md#22-evidence-directory-references) match the preserved primary archive.

Generated code and suggestions were reviewed against the named contract, regression tests and actual runtime evidence before acceptance. Catalogue text was treated as untrusted; diet, allergen, budget, approval and ownership rules live in code. Credentials, raw dataset, generated clients and private account details stay out of Git. Simulated transactions required explicit authorization. Free-model limits, incomplete responses, timeouts and validator limitations are reported as failures or unknowns rather than replaced with invented success.

## AI walkthrough topics for the owner

Be prepared to explain from code and evidence: why remote MCP serves both Genie and external clients; how browser, evaluation, personal and delegated identities differ; why the six chat tools cannot place or cancel; how shared quotes enforce saved and temporary constraints in integer paise; why preview and second approval are separate actions; how cart versions, consumed confirmations and idempotency prevent duplicate orders; how tool events and buffered final text reach the UI; how the fixed-25 denominator and separate recovery preserve honest results; what the auth, malformed-response and rate-limit cases taught; and which limits remain (declared allergen tags, free-model availability, visible transcript reset, per-process throttling, unverified hosted cancellation/replay). As retrospective improvements, verify deployment identity, capture complete usage and finish evidence, improve rate-limit pacing, and test hosted cancellation and approval replay under controlled timing. These are review topics, not a fabricated personal script.

## Detailed chronological entries

The original entries below retain their time-specific results and pending work. Account, database endpoint, order and approval identifiers have been omitted from the public log. Later entries record subsequent outcomes.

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

## 22 December · Phase 2.3 · Shopping cart

- Saksham pushed the profile and search changes as `d1c3a30`. He requested
  a persistent cart as the next step.
- Codex connected the drawer to authenticated cart operations. The existing
  draft stored quantities but lost request limits. Four new columns keep
  the stricter request in force when the cart is reopened. A lint check
  caught redundant state updates on mount. The drawer now starts with a
  loading state and handles the initial read through fetch callbacks.
- The local run passed 77 unit/API tests and 27 catalogue checks. Prisma
  validated the schema and generated the client. Lint, typecheck and the
  production build passed after the loading fix. Applying all four migrations
  twice to disposable PostgreSQL left no pending changes. A development
  request without credentials returned 401.
- The production server used the official menu in a separate local database.
  Parallel requests added two D2114 servings in one line at ₹544 and 20 min.
  A second user's cart stayed empty. A stale clear, an over-budget edit,
  mixed restaurants, a closed shop, meat, peanut and a tight ETA were rejected.
  Chromium checked the ₹450 Pune profile, persistence after reload, quantity
  rejection, removal, submitted filters, clear, guest sign-in and narrow layouts.
- 23 December — Saksham reported P1001 during migration. Codex suggested
  checking connectivity and increasing the direct connection timeout.
  The retry succeeded. Prisma reported four migrations up to date. Both
  connections passed and the catalogue matched all 120 restaurants and
  3,000 dishes. The exact cause of the initial error remains unconfirmed.
- On Windows, Saksham ran 77 unit/API tests, 27 data checks, typecheck,
  lint and the production build successfully. All four groups in
  `node scripts/verify-cart.ts 3001` passed against development Neon.
  He verified that Dal Makhani survived a reload and that two accounts
  kept independent carts after refresh. Codex updated the verification
  notes from his results. Public deployment and live checks remain pending.
- Proposed commit — “Save each user's cart and check the total on every edit”.

| File | Purpose |
| --- | --- |
| `prisma/schema.prisma` | Model the optional cart limits and extra exclusions |
| `prisma/migrations/20261222180000_cart_limits/migration.sql` | Add the fields and database checks without changing existing lines |
| `src/commerce/cart.ts` | Validate constraints, reprice the draft and propose safe changes |
| `src/lib/cart.ts` | Serialize owner writes and persist a valid change atomically |
| `src/lib/accounts.ts` | Share the profile selection and validation with the transaction |
| `src/auth/handlers.ts` | Share JSON field and Origin checks across routes |
| `src/app/api/cart/handler.ts` | Authenticate, parse requests and map cart errors to HTTP |
| `src/app/api/cart/route.ts` | Read or clear the current cart |
| `src/app/api/cart/items/route.ts` | Add servings |
| `src/app/api/cart/items/[dishId]/route.ts` | Replace a quantity or remove a dish |
| `src/app/page.tsx` | Share the cart across navigation and results |
| `src/app/site-header.tsx` | Open the drawer and show the number of servings |
| `src/app/symbols.tsx` | Draw the cart icon |
| `src/app/dish-search.tsx` | Retain the submitted filters alongside results |
| `src/app/dish-cards.tsx` | Add a selected result using those filters |
| `src/app/cart.tsx` | Manage the drawer, request state, versions and account switches |
| `src/app/cart.css` | Style controls and the mobile drawer |
| `test/cart.test.ts` | Verify edit semantics, rejection, recalculation and exact price bounds |
| `test/account.test.ts` | Check authenticated routes, invalid fields, origin and failure handling |
| `scripts/verify-cart.ts` | Run local HTTP checks with two fresh evaluation users |
| `README.md` | Explain migration order, API calls and local verification |
| `ARCHITECTURE.md` | Document row locking, draft limits and invalidation |
| `docs/EXECUTION.md` | Record the current review checkpoint |
| `docs/AI_LOG.md` | Record local checks and Saksham's Windows and Neon results |

## 23 December · Phase 2.4 · Review and place an order

- Saksham pushed the cart as `602a54b` and requested checkout. Codex
  compared the baseline with the 24 files changed in that GitHub commit.
  The existing preview held a total but lacked frozen lines, ETA and a
  retry key. The additive migration keeps these details on the preview.
- Codex added the server transaction, browser flow and tests. The first
  build exposed a missing closing brace in the cart drawer. The corrected
  version passed lint, typecheck, build, 86 unit/API tests and 27 data checks.
  Both development checkout routes returned 401 without credentials.
- In disposable PostgreSQL, all five migrations applied and a second
  deployment found none pending. The production server passed the checkout
  script. Changing the delivery address, price, declared allergens or open
  flag blocked placement. An expired preview failed. A forced order-line
  failure rolled back the transaction and the original approval could retry.
- Chromium covered backing out of a preview, a lost response after placement,
  retrying without a duplicate, and requiring a separate second approval for
  ₹2,176 at phone widths. No real food or payment was involved.
- Saksham applied migration five on development Neon, regenerated Prisma
  Client and verified both connections and the 3,000-dish catalogue. All
  86 unit/API tests and 27 catalogue checks passed on Windows along with
  typecheck, lint, build and all three groups in `scripts/verify-checkout.ts`.
- Saksham tested both checkout paths in the browser. His SQL results showed
  two Pune orders in `PLACED`, each with a 15-minute ETA. The ₹272 order had
  one of one approvals and the ₹2,176 order had two of two. Both previews
  were consumed. Grouping orders by preview ID returned no duplicates.
  Codex updated the verification notes using these results.
- Pending — order tracking, cancellation and verification on a public deployment.
- Proposed commit — “Add order previews and prevent duplicate orders on retry”.

| File | Purpose |
| --- | --- |
| `prisma/schema.prisma` | Store frozen terms and approval state with a unique retry key per owner |
| `prisma/migrations/20261223080000_checkout/migration.sql` | Extend previews and enforce valid approval records |
| `src/commerce/cart.ts` | Expose the approval count from the existing quote |
| `src/lib/cart.ts` | Share cart reads and owner locks with checkout |
| `src/commerce/checkout.ts` | Build the snapshot, recheck terms and decide the next approval step |
| `src/lib/checkout.ts` | Lock trusted data, consume approvals, write the order and return receipts |
| `src/app/api/orders/handler.ts` | Check credentials, origin and exact body fields |
| `src/app/api/orders/preview/route.ts` | Connect preview requests to the checkout service |
| `src/app/api/orders/place/route.ts` | Connect approvals to the same service |
| `src/app/cart.tsx` | Switch between editing, review and the receipt |
| `src/app/checkout.tsx` | Show terms, collect approval and retry the same request after a lost response |
| `src/app/cart.css` | Style delivery details, the extra approval and the receipt |
| `test/checkout.test.ts` | Exercise exact thresholds, stage order, expiry and stale terms |
| `test/account.test.ts` | Cover checkout authentication, input validation and error handling |
| `scripts/verify-checkout.ts` | Check the running API with two independent evaluation users |
| `README.md` | Document checkout setup, responses and testing |
| `ARCHITECTURE.md` | Explain locks, snapshots, the second approval and rollback |
| `docs/EXECUTION.md` | Record the review checkpoint |
| `docs/AI_LOG.md` | Record local tests and the Windows and development Neon checks |

## 23 Dec 2026 · Phase 2.5 · Order progress and cancellation

Saksham pushed checkout in `12e0ae9`. Codex added elapsed-time tracking
and a signed-in order drawer. The brief specifies the five delivery states.
The 10%, 30% and 70% intermediate milestones, preparation cutoff and
default 1× speed are project choices. A stored multiplier keeps active
orders on the same schedule across deployments.

| File | Purpose |
| --- | --- |
| `.env.example` | Document the optional server speed |
| `prisma/schema.prisma` | Store the multiplier on each order |
| `prisma/migrations/20261223090000_order_speed/migration.sql` | Set existing rows to 1× and constrain the range |
| `src/lib/checkout.ts` | Record speed at placement |
| `src/commerce/orders.ts` | Calculate deadlines, timeline, final states and cancellation eligibility |
| `src/lib/orders.ts` | Lock owner-scoped rows, read the database clock and persist progress |
| `src/app/api/orders/tracking.ts` | Validate sessions, origin, inputs and responses |
| `src/app/api/orders/route.ts` | List recent orders |
| `src/app/api/orders/[orderId]/route.ts` | Read a single order |
| `src/app/api/orders/[orderId]/cancel/route.ts` | Accept confirmed cancellations |
| `src/app/cart.tsx` | Reset the order drawer with the account session |
| `src/app/checkout.tsx` | Open tracking from the receipt |
| `src/app/site-header.tsx` | Open history for signed-in users |
| `src/app/symbols.tsx` | Add a receipt icon |
| `src/app/orders.tsx` | Render pages, refresh active orders and ask before cancelling |
| `src/app/orders.css` | Style the timeline, history and compact navigation |
| `test/orders.test.ts` | Exercise clock boundaries and final states |
| `test/account.test.ts` | Test authentication, input rejection and error handling |
| `scripts/verify-orders.ts` | Check isolation and concurrent cancellation on localhost |
| `README.md` | Document the API, timing and local checks |
| `ARCHITECTURE.md` | Describe status transitions, locking and trade-offs |
| `docs/EXECUTION.md` | Mark development verification pending |
| `docs/AI_LOG.md` | Record checks and review scope |

Codex ran 95 unit/API and 27 data tests, Prisma validation and generation,
typecheck, lint and the production build. All passed. The development
server returned 200 for the homepage and 401 for unauthenticated order
reads. A disposable PostgreSQL database accepted all six migrations.
A second deploy had no pending work. The local production server passed
`verify-orders.ts`, restart, overdue milestones, a late cancellation
and a two-page history test. Chromium checked both cancellation choices,
reload and automatic updates through delivery, including a 320 px viewport.

Two local test assumptions needed correction. Moving placement timestamps
changed which order was oldest. Also, an initial accelerated run left
three seconds in preparation before a four-second poll. Codex adjusted
the test timestamps and reran both checks. Very short stages can appear
between polls. Their timestamps stay visible in the timeline.

Saksham applied the sixth migration, regenerated Prisma Client and checked
both connections and the full 120-restaurant catalogue on development Neon.
On Windows all 122 tests, lint, typecheck, build and the order verification
script passed. The browser showed the 10× delivery milestones at 0, 9, 27,
63 and 90 seconds for Dal Makhani. Two accounts had separate order histories.
Cancellation was verified by the API script and the automated browser test.
Public deployment and live verification remain pending.

Proposed commit — `Show order history and allow cancellation before preparation`

## 23 Dec 2026 · Phase 2.6A · Prepare the release database

Saksham confirmed independent order histories and asked to proceed. Codex
kept the release settings separate from local development and added an
explicit preview, status, migration and import workflow.

| File | Purpose |
| --- | --- |
| `package.json` | Expose the local db:release command |
| `scripts/release-db.ts` | Select the target, run the requested step and avoid logging connection strings |
| `scripts/release-target.ts` | Validate Neon URL pairs, TLS settings and exact target confirmation |
| `scripts/seed-catalogue.ts` | Retain the default production refusal and verify the explicit release import before commit |
| `test/release.test.ts` | Exercise the target checks, rejected options and write confirmation |
| `README.md` | Document the operator workflow and checks |
| `ARCHITECTURE.md` | Explain the production boundary and transaction scope |
| `docs/EXECUTION.md` | Leave the public deployment check open |
| `docs/AI_LOG.md` | Record this rehearsal and its limits |

The initial typecheck caught a widened NODE_ENV type. Codex typed the
child environment explicitly. All 98 unit/API tests, 27 data checks,
lint, typecheck and the production build passed. The development server returned 401 for an unauthenticated order read. A local rehearsal routed the Prisma CLI and
driver to disposable PostgreSQL. It rejected a wrong target, applied six
migrations and ran the seed twice, leaving 120 restaurants, 3,000 dishes
and two demo users. An extra restaurant caused an intentional failure,
and the catalogue transaction rolled back. The development file was
unchanged. The rehearsal did not exercise a real Neon release connection.

Saksham confirmed on Windows that Git ignored the release settings file.
All 98 unit/API tests and 27 data tests passed, along with typecheck and
lint. The production database initially had no public tables. He checked
both connections, applied the six pending migrations and confirmed the
schema was current. The release command passed catalogue import, field
verification and demo account setup. His production SQL query returned
120 restaurants (111 open, nine closed), 3,000 dishes, six cities, two
users, two profiles and zero orders.

Codex updated the README, execution checklist and this log from the
reported checks. Hosted login and ordering still need verification.

Proposed commit — `Check the release database before migrations and catalogue imports`

## 23 Dec 2026 · Phase 2.6B · Node.js runtime

Saksham pushed the release workflow as `0dbcb27`. Codex checked the five
affected files against that revision. The previous open-ended Node range
allowed Vercel to choose a newer major version than the one tested here.
See [Vercel's version rules](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).

- `package.json` now requests `^24.7.0` to preserve the existing minimum
  and stay on Node 24. The root entry in `package-lock.json` matches.
  No package versions changed.
- `README.md` documents the runtime. `docs/EXECUTION.md` records the
  hosted version check. `docs/AI_LOG.md` records the local evidence.

The range accepted 24.7.0 and 24.24.0 and rejected 24.6.0, 25.0.0 and
26.13.0. With dependencies already installed, Prisma generation and
the Next.js production build passed without database credentials or the
raw dataset. The 98 unit/API and 27 data tests, typecheck and lint passed.
The dataset was available for the data tests. The first hosted build,
public URL and live smoke checks are pending.

Proposed commit — `Keep Vercel builds on Node 24`

## 23 Dec 2026 · Phase 2.6B · Check the hosted app

Saksham built locally on Node 24.24.0 and pushed `20d1025`. Codex checked
the public site as a guest. A previous catalogue request returned 503.
The next check returned four Bengaluru dishes at 30 minutes and just
the ₹272 dosa at 25. The reason for the earlier failure is unconfirmed.

- `scripts/smoke.ts` checks search and demo login. With `--place-demo`,
  a separate evaluation user tests checkout, retries and tracking.
- `scripts/smoke.sh` starts the same check from a shell. `.gitattributes`
  keeps that script on LF when the repo is checked out on Windows.
- `test/smoke.test.ts` covers invalid origins and options, stopping on
  a 503 and keeping response details out of the terminal.
- `.env.example` names the shell variable. `README.md` explains the
  target and writes, `docs/EXECUTION.md` tracks the remaining checks
  and `docs/AI_LOG.md` records the evidence.

Codex ran 100 unit/API tests, 27 data checks, typecheck and lint.
Against the local production build with disposable PostgreSQL, the
default check created no orders. The shell and Node full runs each
created exactly one order including the retry. The speed check accepts
the simulator's full 1–300 range.

Saksham ran the default and full checks on the Vercel URL from PowerShell.
Both passed. His production Neon query showed one Bengaluru evaluation
order for a single Mysore Masala Dosa (Regular) at ₹272, with a 20-minute
ETA, 10× speed, one required and completed approval and a consumed preview.
The retry returned the original receipt and the duplicate-preview query
returned no rows. The stored status was PLACED. Reading the table directly
does not run the simulator.

Codex corrected the outdated deployment status in `README.md`, separated
the live HTTP result from the browser review in `docs/EXECUTION.md` and
recorded the supplied evidence here. Saksham repeated the live search and
session checks without checkout and confirmed separate logins in normal
and incognito windows. The HTTP checks cannot establish the deployed
revision, Node version or environment variable settings.

Proposed commit — `Check search, login and checkout on a deployed site`

## 23 Dec 2026 · Phase 3.1 · Remote MCP server foundation

Antigravity installed `@modelcontextprotocol/sdk@1.32.3` and implemented the
stateless Streamable HTTP foundation at `/mcp` (`src/app/mcp/route.ts` on
`runtime = "nodejs"`, `dynamic = "force-dynamic"`). Each `POST` request
validates any present `Origin` header, authenticates `pat_` and `eval_`
Bearer tokens via `AccountStore.resolve` (rejecting cookies, `web_` tokens,
revoked/expired tokens and kind mismatches with `401` and a `WWW-Authenticate: Bearer`
challenge, and failing closed with `503` on storage errors), and creates a
request-scoped `McpServer` (`twiggy-genie` `0.1.0`, `capabilities: { tools: {} }`)
paired with `WebStandardStreamableHTTPServerTransport` (`sessionIdGenerator: undefined`,
`enableJsonResponse: true`). `GET`, `DELETE`, `PUT` and `PATCH` return `405`
with `Allow: POST` so stateless clients do not hold open SSE streams.

| File | Purpose |
| --- | --- |
| `package.json`, `package-lock.json` | Install `@modelcontextprotocol/sdk@1.32.3` |
| `src/mcp/auth.ts` | Validate Bearer `pat_`/`eval_` tokens against `AccountStore` |
| `src/mcp/server.ts` | Construct fresh request-scoped `McpServer` (`twiggy-genie` `0.1.0`) |
| `src/mcp/handler.ts` | Enforce Origin policy, stateless `POST` dispatch, `Cache-Control: private, no-store` and cleanup |
| `src/app/mcp/route.ts` | Mount `/mcp` on Node.js runtime (`POST`, `GET`, `DELETE`, `PUT`, `PATCH`) |
| `test/mcp-auth.test.ts` | Cover Bearer auth, token kinds, expiry/revocation, DB failures and identity isolation |
| `test/mcp-protocol.test.ts` | Cover SDK client `initialize`, negotiation, `ping`, `tools/list`, methods and Origin checks |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document Phase 3.1 endpoint, auth, testing, status and log |

An initial `npm run typecheck` caught an inferred `{ cookie?: undefined }`
union in `test/mcp-auth.test.ts`; typing the array explicitly resolved it.
In the automated suite, 114 unit/API tests (including 14 new MCP tests),
27 data tests, `typecheck`, `lint` and `next build` passed. `npm audit --omit=dev`
reported two high-severity entries for one advisory on `prisma -> mysql2@3.24.4`
and none on `@modelcontextprotocol/sdk@1.32.3`. Live deployment, local
manual `dev` server MCP requests, MCP Inspector verification and Phase 3.2
commerce tools remain pending Saksham's review.

Proposed commit — `Add stateless Streamable HTTP MCP foundation and Bearer auth at /mcp`

## 23 December · Phase 3.2 · Restaurant search and menu services

Freebuff implemented the reusable service layer for the future
`search_restaurants` and `get_menu` MCP tools. The brief names the tools and
purposes only, so the typed argument and response contract is documented in
`README.md` and uses the existing `under` / `upTo` budget mode.

| File | Purpose |
| --- | --- |
| `src/commerce/restaurants.ts` | Pure saved-profile search grouping, deterministic ranking, pagination, menu retrieval and structured errors |
| `src/lib/restaurants.ts` | Prisma-backed `searchRestaurants` and `getMenu` services with safe failure handling |
| `src/lib/search-catalogue.ts` | Add `readRestaurantMenu` for one restaurant, including closed rows |
| `src/commerce/quote.ts` | Share `deliveryMinutes` between `quoteCart` and menu ETA |
| `test/restaurants.test.ts` | Cover grouping, ranking, limits, menu retrieval, diet/allergen/budget/ETA rules, availability and invalid IDs |
| `test/restaurants-service.test.ts` | Cover Prisma service wiring, validation before reads and safe catalogue failures |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document the service contract, architecture, checks and pending work |

Two test expectations were corrected during development: a ₹300 `upTo` cap
correctly rejects a ₹300.01 dish, and a non-array `allergens` value correctly
returns `MISSING_ALLERGEN_DATA` rather than `INVALID_INPUT`. An initial
typecheck failed because `assert.equal`/`assert.ok` narrowed the outcome
unions; the test helpers now use `assert.fail`. No MCP tool was registered,
the REST handlers were not changed and no schema migration was needed.

Automated checks: all 135 unit/API tests (21 new), 27 data tests, typecheck,
lint and the production build passed locally on Node 24.24.0. `npm audit
--omit=dev` still reports two high entries (mysql2 and its parent prisma) for
one advisory, GHSA-f763-mv98-7rv9; the fix is the breaking `prisma@8.0.1`, so
no upgrade was made. The advisory applies to MySQL connections under
`NO_BACKSLASH_ESCAPES`; this app uses PostgreSQL through the Neon adapter and
`mysql2` is only a Prisma CLI dependency. Live deployment, local `npm run dev`
requests through `/mcp`, MCP Inspector and human review of Phase 3.2 remain
pending.

Proposed commit — `Add saved-profile restaurant and menu services`

## 23 Dec 2026 · Phase 3.3 · Catalogue MCP tool registration

Freebuff implemented Phase 3.3. Phase 3.2 was committed as `fd93b81` before
work started. Exactly two read-only tools are registered on the request-scoped
`/mcp` server: `search_restaurants` and `get_menu`. The brief names the tools
and purposes only, so the input and output contract is this project's choice
and is documented in `README.md`. It follows the Phase 3.2 service contract and
keeps the `under` / `upTo` budget spelling. `zod@4.6.7` was already installed
through the MCP SDK; it is now a direct dependency so the tool code can import
it.

| File | Purpose |
| --- | --- |
| `package.json`, `package-lock.json` | Declare `zod@4.6.7` as a direct dependency |
| `src/mcp/tools.ts` | Define strict Zod input and output schemas, register the two SDK tools, format rupee strings, enforce the 10-dish cap, paginate and return safe tool errors |
| `src/mcp/server.ts` | Bind the request-scoped `McpServer` to the authenticated profile and injected catalogue services |
| `src/mcp/handler.ts` | Require catalogue services and pass `auth.identity.profile` with no shared user state |
| `src/app/mcp/route.ts` | Wire the Prisma-backed `searchRestaurants` and `getMenu` services lazily per call |
| `test/mcp-tools.test.ts` | Add 11 SDK-client tests for discovery, schemas, successful search and menu, profile limits and bypass attempts, input rejection, service errors, empty results, pagination, the 10-dish cap, identity isolation, token kinds and safe database failures |
| `test/mcp-protocol.test.ts` | Expect exactly the two tools with output schemas and pass services through the handler |
| `test/mcp-auth.test.ts` | Pass catalogue services to the handler and keep authentication coverage unchanged |
| `test/mcp-fixture.ts` | Share an in-memory account store and an offline catalogue that runs the real pure commerce services |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document tool contracts, examples, limits, security, checks, local runtime result and pending work |

Both tools use `registerTool` with strict Zod objects, so unknown fields such
as `userId`, `accountId`, access tokens and saved profiles are rejected before
a service call. The profile comes only from the Bearer token. Successful
calls return a short text summary and `structuredContent` matching the
declared output schema. Output money is an exact two-decimal INR rupee string
(`priceRupees`, `totalRupees`); internal paise are never exposed. Expected
service failures and unexpected service exceptions return `isError: true`
with fixed safe `Error [CODE]: message` text. Error results have no
`structuredContent`, because the SDK client validates any present
`structuredContent` against the success output schema. Empty results stay
successful with zero counts.

A search response returns at most 10 dishes across all restaurants.
`dishesPerRestaurant` is capped at `max(1, floor(10 / limit))` and
`dishLimit.dishesTruncated` reports any reduction. Per-restaurant
`eligibleDishCount`, `returnedDishCount`, `omittedDishCount`, full totals and
`pagination.nextOffset`/`hasMore` keep every omission explicit. `get_menu`
pages eligible dishes with `limit` 1-10 and `offset` while keeping full
`menuSize` and `eligibleDishCount`. Saved diet and declared allergens apply to
both tools; `get_menu` does not apply budget or delivery limits and neither
tool claims checkout eligibility.

Test expectations corrected during development: the diet enum order in the
schema test, the default search returned 7 dishes (2 + 3 + 2) rather than 9,
and the Prisma-backed menu read ran once per call. `declaredAllergens` is
typed as an exact string array at the MCP boundary because the Phase 3.2
service returns the validated catalogue tags without narrowing the type;
catalogue rows already fail closed in `mapMenus` if a tag is not official.

Automated checks on Node 24.24.0: all 146 unit/API tests (11 new), 27 data
tests, Prisma route typegen and TypeScript, ESLint, the production build and
`git diff --check` passed. `npm audit --omit=dev` still exits 1 with two high
entries for the known `mysql2` advisory GHSA-f763-mv98-7rv9 through the Prisma
CLI; no upgrade was made because the fix is the breaking `prisma@8.0.1` and
the runtime uses PostgreSQL through the Neon adapter.

Local runtime check: a second dev server on port 3011 exited because Next
found the existing local development server on `127.0.0.1:3000`. The check
ran against that server and the development database in `.env` without
printing secrets. It used a fresh evaluation account (Bengaluru, vegetarian,
excludes peanut, ₹300). `/mcp` `initialize` returned 200 with `twiggy-genie`
`0.1.0`, `notifications/initialized` returned 202, and `tools/list` returned
exactly `search_restaurants` and `get_menu` with output schemas.
`search_restaurants` with `{}` returned city Bengaluru, 18 restaurants, 209
eligible dishes, 9 returned dishes and first restaurant R085 at `272.00`.
`get_menu` for R085 returned Sweet Corner 85 with `menuSize` 25,
`eligibleDishCount` 20, 10 returned dishes and first dish D2101 at `272.00`.
The check created one evaluation account in the development database. No
production credentials were used. MCP Inspector, the live Vercel deployment,
the remaining six tools and human review of Phase 3.3 remain pending.

Proposed commit — `Register search_restaurants and get_menu MCP tools`

## 23 Dec 2026 · Phase 3.4 · Cart MCP tools

Freebuff implemented Phase 3.4. Phase 3.3 was committed as `3e975a5` before
work started, with a clean tree. Exactly two more tools are registered on the
request-scoped `/mcp` server: `add_to_cart` and `view_cart`. `tools/list` now
returns exactly four tools. Both reuse the existing `runCart` service,
`planCart`/`cartView`/`quoteCart` rules and Prisma cart tables; there is no
MCP-specific cart. `handleMcpRequest` now passes the verified `Identity` to
`createMcpServer`; cart tools receive only the token owner's `id` from the
request-scoped closure and no tool accepts ownership, token, profile, price or
restaurant fields.

| File | Purpose |
| --- | --- |
| `src/mcp/tools.ts` | Add strict `add_to_cart` and `view_cart` input schemas, shared `cartOutputSchema`, cart summaries, safe errors and `registerCartTools` |
| `src/mcp/server.ts` | Accept the authenticated `Identity` and register both catalogue and cart tools per request |
| `src/mcp/handler.ts` | Pass the verified identity and extended services to the server |
| `src/app/mcp/route.ts` | Bind `cart: runCart` beside the Prisma catalogue services |
| `test/mcp-fixture.ts` | Add an in-memory `CartService` that runs the real `planCart` rules per authenticated user ID, plus per-store cart injection |
| `test/mcp-cart-tools.test.ts` | Add 12 SDK-client tests for schemas, empty and populated carts, totals, repeat adds, budgets, approvals, guardrails, rollback, REST/MCP sharing, identity isolation, auth and safe failures |
| `test/mcp-tools.test.ts`, `test/mcp-protocol.test.ts` | Expect four tools with their annotations, strict schemas and unregistered remaining tools |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document the four tools, contracts, mutation semantics, shared persistence, guardrails, checks, runtime result and remaining tools |

`add_to_cart` takes a required `dishId`, quantity 1-100 (default 1), and
optional tightening `budgetRupees`, `budgetMode`, `maxMinutes`, `diet` and
`allergens`. It returns the updated cart with exact rupee strings, totals,
remaining budget, ETA, confirmation count and any problem. Adding the same
dish increments its quantity, so the tool is explicitly
`idempotentHint: false`; `destructiveHint` is `false` because the operation is
strictly additive. Rejected additions return `isError: true` with the existing
commerce code and leave the persisted cart unchanged. `view_cart` has an empty
strict input and returns the current `cartView` mapped to rupee strings;
an empty cart is a successful result. Error results keep the `Error [CODE]:
message` text format without `structuredContent` because the SDK client
validates any present `structuredContent` against the success output schema.

Corrections during development: test helper service parameters were typed as
`McpCatalogueServices` so custom Prisma/failure services can still be wrapped
with a per-store cart; the persistence test budget was raised to ₹2,000 after
its repeat-add arithmetic correctly exceeded ₹1,000; and one transient Windows
`npm test` run hit `spawn UNKNOWN`/OpenSSL resource errors under parallel test
file spawning, after which `npm test` alone passed all 158 tests.

Automated checks on Node 24.24.0: all 158 unit/API tests (12 new), 27 data
tests, `npm run typecheck`, `npm run lint`, `npm run build` and
`git diff --check` passed. `npm audit --omit=dev` still exits 1 with two high
entries from the known `mysql2` advisory GHSA-f763-mv98-7rv9 through the Prisma
CLI; no upgrade was made because the fix is the breaking `prisma@8.0.1`.

Local runtime check: the development server ran on `127.0.0.1` using the
development `.env` database (Next selected port 55976) and the check created
one fresh evaluation account (Bengaluru, vegetarian, excludes peanut, ₹1000)
without printing tokens. `initialize` returned 200 (`twiggy-genie` `0.1.0`),
`notifications/initialized` returned 202, and `tools/list` returned exactly
`search_restaurants`, `get_menu`, `add_to_cart` and `view_cart`.
`view_cart` returned an empty cart; `search_restaurants` returned R085 and
`get_menu` returned D2101 Masala Dosa at `272.00`; `add_to_cart` for D2101
returned total `272.00`; `view_cart` returned the same persisted cart; and
`GET /api/cart` with the same Bearer token returned version 1, D2101 quantity
1 and `27200` paise. An `add_to_cart` call for unknown dish `D9999` returned
`Error [NOT_FOUND]` with no structured content, and both the MCP and REST
carts stayed unchanged. No preview or order was placed. The temporary check
script was deleted. MCP Inspector, the live Vercel deployment, the remaining
four tools (`preview_order`, `place_order`, `track_order`, `cancel_order`),
Genie chat and human review remain pending.

Proposed commit — `Add add_to_cart and view_cart MCP tools`

## 23 Dec 2026 · Phase 3.5 · Order preview and placement MCP tools

Freebuff implemented Phase 3.5. Phase 3.4 was committed as `48c4e53` (clean
tree) before work started. Exactly two more tools are registered on the
request-scoped `/mcp` server: `preview_order` and `place_order`. `tools/list`
now returns exactly six tools. Both reuse the existing `runCheckout` service
from `src/lib/checkout.ts` and the shared `OrderPreview`/`Order`/cart tables,
so REST and MCP share carts, previews and orders. There is no new order system,
no migration and no MCP-specific persistence.

| File | Purpose |
| --- | --- |
| `src/mcp/tools.ts` | Add strict `preview_order` and `place_order` input/output schemas, checkout summaries, safe checkout errors, rupee mapping and `registerCheckoutTools` |
| `src/mcp/server.ts` | Register the checkout tools on each request-scoped server with the verified `Identity.id` |
| `src/app/mcp/route.ts` | Bind `checkout: runCheckout` beside the existing catalogue and cart services |
| `test/mcp-fixture.ts` | Add shared in-memory draft state, a live-getter cart, an in-memory `CheckoutService` using the real pure checkout rules with a controlled clock, and per-store checkout/clock/order helpers |
| `test/mcp-checkout-tools.test.ts` | Add 12 SDK-client tests for schemas, empty preview, frozen preview/expiry, ownership, thresholds, placement/replay, idempotency/concurrency, stale cart/profile/price/closure, REST↔MCP sharing, auth and safe failures |
| `test/mcp-tools.test.ts`, `test/mcp-protocol.test.ts` | Expect exactly six tools, updated annotations and schemas, and unregistered remaining tools `track_order`/`cancel_order` |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document six tools, exact preview/place contracts, lifetime, approval thresholds, human-consent limitation, idempotency, shared persistence, guardrails, checks, runtime and remaining tools |

`preview_order` takes only optional `cartVersion`, persists a frozen `
OrderPreview` for 10 minutes, rechecks all current commerce rules, returns the
existing preview token and epoch expiry, and never places an order. Because it
writes preview state it declares `readOnlyHint: false`, `destructiveHint:
false`, `idempotentHint: false`, `openWorldHint: false`. `place_order` takes
`confirmationId`, literal `approved: true`, `idempotencyKey` and optional
`secondApprovalId`; it validates preview ownership, expiry, approval stage,
frozen quote and current cart/profile/menu/restaurant state, creates one
simulated order transactionally and clears the cart. Its annotations are
`readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`,
`openWorldHint: false`; safe retries require the same key and exact arguments.
Totals up to exactly ₹2,000 need one approval; totals strictly above ₹2,000
need two explicit approvals through `confirm_again` and `secondApprovalId`.
The backend can validate only caller-supplied confirmation inputs; these are
not independent proof of human consent, and this is documented in the tool
description and README. No Genie confirmation UI was built.

Corrections during development: three initial test expectations were wrong
relative to the existing checkout rules: a consumed preview with a different
key returns `KEY_CONFLICT` (not `ALREADY_USED`), cart version numbers step once
for each add and once for the clearing placement (the test expected the old
version), and a null cart problem makes `problem?.code` undefined rather than
null. The fixture's live catalogue getter and shared draft map were needed so
price/closure changes and REST/MCP cart sharing are tested against the real
state. During the local runtime check, the earlier local dev server (PID
13000, from Phase 3.4) returned HTTP 500 on the dynamic REST order read; after
stopping that server and starting a fresh one, the REST read returned 200.
The measured preview lifetime was about 10.07 minutes because the database
clock was a few seconds ahead of the local clock. The REST tracking response
has no `deliveryAddress` field, so the check compared shared fields and the
MCP-only address against the preview. The temporary script was deleted; no
raw tokens or preview tokens were printed or persisted.

Automated checks on Node 24.24.0: `npm test` passed 170 unit/API tests (12 new),
`npm run test:data` passed 27, `npm run typecheck` exited 0, `npm run lint`
exited 0 (after removing one unused test import), `npm run build` exited 0 and
`git diff --check` exited 0. `npm audit --omit=dev` exited 1 with the known two
high entries from the `mysql2` advisory GHSA-f763-mv98-7rv9 through the Prisma
CLI; no upgrade or `npm audit fix --force` was run.

Local runtime verification used the development `.env` database and a fresh
development server, with one fresh evaluation account (Bengaluru, vegetarian,
excludes peanut, ₹1000). The check verified `tools/list` with exactly six
tools, search R085, menu D2101 at `272.00`, adding D2101, `view_cart`, and a
preview whose total and items matched the cart. Two placements without
sufficient approval (`approved: false` and missing `approved`) returned SDK
input validation errors and REST `GET /api/orders` showed zero orders. An
explicitly authorized simulated placement with `approved: true` and a UUID key
returned `state: "placed"`, status `PLACED` and total `272.00`; the identical
retry returned `replayed: true` with the same order ID and `placedAt`. REST
`GET /api/orders` showed exactly one order, and `GET /api/orders/<orderId>`
matched the MCP order on ID, restaurant, items, `27200` paise total, ETA, city,
`placedAt` and status with a nonempty timeline. After placement, MCP and REST
carts were empty at version 2 with no restaurant. MCP Inspector, the live
Vercel deployment, human review, Genie chat and the remaining two tools
(`track_order`, `cancel_order`) remain pending.

Proposed commit — `Add preview_order and place_order MCP tools`

## 23 Dec 2026 · Phase 3.6 · Order tracking and cancellation MCP tools

Freebuff implemented Phase 3.6. Phase 3.5 was already committed as `55769f3`
(`Add order preview and checkout to MCP`) with a clean working tree before
work started. Baseline `npm test` passed 170 tests, `npm run test:data` passed
27, and `npm run typecheck` and `npm run lint` exited 0. Exactly two more
tools are registered on the request-scoped `/mcp` server: `track_order` and
`cancel_order`. `tools/list` now returns exactly the eight mandatory tools:
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`,
`place_order`, `track_order` and `cancel_order`. Both reuse the existing
`runTracking` service in `src/lib/orders.ts` and the shared `Order` table and
timeline, with no separate MCP order store, no migration and no background
worker.

| File | Purpose |
| --- | --- |
| `src/mcp/tools.ts` | Add strict `track_order`/`cancel_order` input schemas, shared tracked-order output schema, summaries, safe order errors and `registerOrderTools` |
| `src/mcp/server.ts` | Register the order tools on each request-scoped server with the verified `Identity.id` |
| `src/app/mcp/route.ts` | Bind `tracking: runTracking` beside the existing catalogue, cart and checkout services |
| `src/commerce/orders.ts`, `src/lib/orders.ts` | Add `restaurantId` to the shared `TrackedOrder` view from the existing `Order.restaurantId` column (also present in the REST tracking response) |
| `test/mcp-fixture.ts` | Extend in-memory orders with simulator timestamps and add an in-memory `TrackingService` using the real pure `advance` rules and controlled clock; add per-store tracking helper and service wiring |
| `test/mcp-order-tools.test.ts` | Add 10 SDK-client tests for schemas, tracking fields and progression, invalid/unknown/foreign IDs, cancellation eligibility and retries, concurrency, cancelled orders staying final, REST↔MCP sharing, auth, bypass-field rejection and safe failures |
| `test/mcp-tools.test.ts`, `test/mcp-protocol.test.ts` | Expect exactly eight tools, updated annotations and schemas, and a genuinely unregistered tool name (`rate_order`) for the not-found check |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document eight tools, exact track/cancel contracts, lifecycle, timeline, cancellation policy, retry and concurrency behavior, consent limit, shared persistence, checks, runtime and remaining Phase 3.7/3.8 work |

`track_order` takes strict `{ orderId }` (UUID shape checked by the tool) and
returns the existing tracked-order contract mapped to exact rupee strings:
`orderId`, `restaurant { restaurantId, name }`, items with `dishId`, `name`,
`quantity`, `unitRupees`, `lineRupees`, `totalRupees`, `status`, `placedAt`,
`etaMinutes`, `estimatedDeliveryAt`, `simulationSpeed`, `deliveryCity`,
`canCancel` and `timeline[]` (`{ status, at }`, with `at: null` for unreached
stages). Unknown and foreign orders both return `ORDER_NOT_FOUND` (`Order
unavailable.`). Because the existing simulator persists elapsed milestone
changes on reads, the tool declares `readOnlyHint: false`,
`destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`; it
never cancels.

`cancel_order` takes strict `{ orderId, confirmed: true }`, matching the REST
`{"confirmed":true}` contract. It returns the same tracked-order output with
`status: CANCELLED`, `canCancel: false`, `estimatedDeliveryAt: null` and the
final `CANCELLED` timeline event. Existing rules are preserved: cancellation
is allowed only while `PLACED` or `ACCEPTED`, before `PREPARING` starts at the
30% of ETA (divided by the stored simulation speed) boundary; at or after that
boundary the tool returns `TOO_LATE_TO_CANCEL` (`Cancellation closed when
preparation started.`) and never sets `CANCELLED`, though the existing service
still persists milestones already due at the sampled database time. Repeated
cancellation of a cancelled order succeeds with the same order, timestamp and
timeline and adds no duplicate event; concurrent cancellations serialize on
the owner-filtered `FOR UPDATE` row lock and share one cancellation timestamp;
cancelled orders never progress to delivered. Cancellation never restores or
creates a cart and never simulates a refund or payment. Annotations:
`readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`,
`openWorldHint: false`. Both tool descriptions require explicit intent, and
`confirmed: true` is documented as a caller declaration, not independent proof
of human consent. No user ID, status, price or policy override is accepted.
Expected failures use `isError: true` with `Error [CODE]: reason` text and no
`structuredContent`; unexpected failures use safe `ORDERS_UNAVAILABLE` text.

Corrections during development: the first run of the new failure test called
`track_order` with the intentionally failing tracking service for its final
"order unchanged" check, so it failed with `ORDERS_UNAVAILABLE`; the check now
uses a normal client. One duplicated assertion line was removed. The earlier
concern that the task brief suggested `readOnlyHint: true` for `track_order`
if it did not persist state was resolved by inspecting `runTracking`, which
persists status changes on reads; the annotation and description therefore
state `readOnlyHint: false`.

Automated checks on Node 24.24.0: `npm test` passed 180 unit/API tests (10 new),
`npm run test:data` passed 27, and `npm run typecheck`, `npm run lint`,
`npm run build` and `git diff --check` exited 0. `npm audit --omit=dev` exited 1
with the known two high entries from the `mysql2` advisory
GHSA-f763-mv98-7rv9 through the Prisma CLI; no upgrade or `npm audit fix
--force` was run. `git status --short` shows only the Phase 3.6 files.

Local runtime verification used the development database,
separate from the release database, with the
development `ORDER_SIMULATION_SPEED=10` and a fresh development server on
`127.0.0.1:59031` (port checked free first). One fresh evaluation account
(Bengaluru, vegetarian, excludes peanut, ₹1000) was created. Raw bearer
tokens, preview tokens and confirmation IDs were never printed or persisted;
the temporary script in the system temp folder was deleted and only that
server was stopped. The check verified `initialize`, `tools/list` with exactly
eight tools, search and menu selection, `add_to_cart`, `view_cart`, a matching
`preview_order`, an explicitly authorized simulated `place_order`,
`track_order` with actual items, total, status and timeline, REST
`GET /api/orders/<orderId>` matching MCP on all shared fields, an explicitly
authorized `cancel_order` returning `CANCELLED` with one `CANCELLED` event and
null `estimatedDeliveryAt`, `track_order` matching the cancelled state, REST
returning the same cancelled state and timeline, repeated cancellation through
MCP and REST keeping one `CANCELLED` event, REST order history showing one
cancelled order with no duplicate event, and the cart empty after placement and
unchanged by cancellation. The runtime created one evaluation account and one
simulated cancelled order in the development database. MCP Inspector, live
Vercel deployment, human review, Phase 3.7 cross-tool hardening and Phase 3.8
production deployment verification remain pending.

Proposed commit — `Add track_order and cancel_order MCP tools`

## 24 Dec 2026 · Phase 3.7 · MCP guardrails and cross-tool integration

Freebuff implemented Phase 3.7. Phase 3.6 was already committed as `cfcb3e0`
(`Add order tracking and cancellation to MCP`) with a clean working tree before
work started. Baseline `npm test` passed 180 unit/API tests, `npm run
test:data` passed 27, and `npm run typecheck` and `npm run lint` exited 0.
All eight mandatory tools remain registered; no tool, schema, commerce rule,
migration, Genie chat, confirmation UI, OAuth or real payment was added.

| File | Purpose |
| --- | --- |
| `test/mcp-e2e.test.ts` | Add 11 SDK-client cross-tool tests: A ordering lifecycle, B cancellation, C food-safety bypasses and profile edits, D budget/ETA boundaries and saved versus temporary limits, E approval/replay/concurrency, F cross-account isolation, G malicious catalogue text, G2 ingestion drops descriptions, H shared REST/MCP state, I error contract and SDK structured-error probe, J request limits |
| `src/mcp/handler.ts` | Add exported `MAX_MCP_REQUEST_BYTES = 64 * 1024` and pass `maxRequestBodySize` to the Streamable HTTP transport |
| `src/mcp/server.ts` | Add exported `MAX_TOOL_INPUT_ELEMENTS = 100` and pass `maxToolInputElements` to `McpServer` |
| `test/mcp-fixture.ts` | Pass the injected catalogue to in-memory cart and tracking stores so untrusted-catalogue tests use one catalogue everywhere |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document the Phase 3.7 audit, fixes, verified protections, error contract, temporary constraint limits, consent limitation, prompt-injection trust boundary, dependency advisory, coverage table and validation evidence |

Audit findings: existing commerce code already enforced the mandatory
food-safety, budget/ETA, checkout, ownership and tracking rules; no mandatory
functional or security gap in commerce code required a change. Two resource
limits were added: the MCP HTTP handler now caps request bodies at 64 KiB
(413 on oversize, below the SDK default), and each request-scoped `McpServer`
caps tool input at 100 elements before Zod parsing. Existing Zod bounds
already limited strings, allergens (max 7), quantity (1–100), ETA (max 1440),
pagination (limit 1–10, offset 0–1000) and returned dishes (max 10 per
response). No in-memory rate limiter was added or claimed as distributed.

Error contract: expected commerce failures stay `isError: true` with
`Error [CODE]: reason` text and no `structuredContent`. An actual SDK 1.32.3
probe test showed the client validates any `structuredContent` even when
`isError` is true, so a structured error payload is not backward compatible
with the strict success output schemas; the text-only format was preserved
and Genie must interpret the code prefix. Unexpected errors use safe generic
codes/text with no stack traces, SQL, database strings, paths, tokens,
passwords or other users' data.

Temporary budget/ETA investigation: saved profile limits are always enforced.
Temporary limits passed to `add_to_cart` persist on the cart draft
(`maxPaise`, `maxMinutes`, `requestedDiet`, `excludedAllergens`) and can only
tighten, so later cart, preview and placement checks enforce them. Temporary
filters passed only to `search_restaurants` or `get_menu` are discovery-only
and must be passed by the assistant to `add_to_cart`. No new persistence
architecture was added; this limitation is documented for Genie chat.

Consent limitation: `approved: true`, the preview confirmation ID and
`secondApprovalId` are backend-validated client declarations, not independent
proof of human consent. The confirmation protocol is preserved; Genie chat
must show the preview and obtain explicit user approval bound to the
account/session before placement, and explicit intent before cancellation.
This gate is not implemented in Phase 3.7.

Prompt-injection boundary: ingestion drops restaurant descriptions and
retains only structured fields; malicious instruction-like catalogue names
remain data in bounded outputs. Tests show they cannot trigger actions,
override commerce rules or reveal tokens, and catalogue text is never
dynamically evaluated. Because MCP results will reach an LLM in Genie chat,
complete prompt-injection resistance is not claimed before that chat exists;
Day 4 must treat all tool output as untrusted data, keep rules in code and
add an application-side approval gate.

Dependency advisory: `npm audit --omit=dev` exits 1 with two high entries for
`GHSA-f763-mv98-7rv9` (`mysql2 <= 3.24.6`) through
`twiggy-genie -> @prisma/client@7.10.1 -> prisma@7.10.1 -> mysql2@3.24.4`.
The app uses Neon PostgreSQL, not `mysql2`, at runtime; the advisory path is
the Prisma CLI/config dependency. Latest `mysql2` is 3.27.0;
`npm audit fix --force` would install breaking `prisma@8.0.1`. No dependency
change was made, the advisory remains unresolved and the project is not
claimed to have zero vulnerabilities.

Automated checks on Node 24.24.0: `npm test` passed 191 unit/API tests (11 new),
`npm run test:data` passed 27, and `npm run typecheck`, `npm run lint`,
`npm run build` and `git diff --check` exited 0. `npm audit --omit=dev` exited
1 with the known two high entries. `git status --short` shows only the
Phase 3.7 files. The new tests reuse the existing MCP SDK-client fixture and
real pure commerce/checkout/order rules; no rule being tested is mocked away.

Local runtime verification used the development database
and a
fresh isolated development server on `127.0.0.1:59041`; an unrelated
development server already held port 59031 and was left running. Two fresh
evaluation accounts (Bengaluru, vegetarian, excludes peanut, ₹1000) were
created, with `ORDER_SIMULATION_SPEED=1` on the verification server. The
check verified exactly eight tools, shared REST/MCP cart state, preview
creating no order, invalid approval rejection with no order created,
simulated placement, same-key retry replaying one order, shared REST/MCP
tracking and cart clearing, eligible cancellation with one `CANCELLED` event
through repeat and REST, cross-account rejection with matching
`ORDER_NOT_FOUND`, spoofed `userId` rejection, malformed JSON 400, foreign
Origin 403, missing auth 401 with `WWW-Authenticate: Bearer`, 70 KiB body
413, private no-store headers and no token echo. Raw tokens and preview IDs
were never printed or persisted. The temporary script and isolated server
copy were deleted and only the verification server was stopped. The runtime
created two evaluation accounts and one simulated cancelled order in the
development database. MCP Inspector, production MCP deployment verification,
human review and Phase 3.8 remain pending.

Proposed commit — `Harden MCP guardrails and add end-to-end tests`

## 24 Dec 2026 · Phase 3.8 · Live MCP deployment and smoke verification

Freebuff implemented Phase 3.8. Phase 3.7 was committed as `cc4e8a7`
(`Harden MCP guardrails and add end-to-end tests`) and pushed to `origin/main`;
the working tree was clean before work started. GitHub's commit status API for
`cc4e8a7` reported a completed Vercel deployment at 2026-12-24T16:01:00Z.
Baseline `npm test` passed 191, `npm run test:data` passed 27, and
`npm run typecheck` and `npm run lint` exited 0. No Genie chat, LLM provider,
confirmation UI, OAuth, extra MCP tool, migration, payment or deployment
configuration change was made.

| File | Purpose |
| --- | --- |
| `scripts/mcp-smoke.ts` | Add reusable Node 24 MCP smoke check using the official SDK Streamable HTTP client; configurable `BASE_URL`, optional `MCP_SMOKE_TOKEN` and `MCP_SMOKE_TIMEOUT_MS`, non-ordering default, explicit `--full-lifecycle` opt-in, redaction, safe failures, cleanup and nonzero failure exit |
| `test/mcp-smoke.test.ts` | Add 11 mocked-transport/fetch tests for argument, base URL and timeout parsing, exact eight-tool validation, credential redaction, non-ordering default, supplied-token flow, full lifecycle opt-in, failure exit/cleanup and safe failed requests |
| `package.json` | Add `mcp:smoke` script (`node scripts/mcp-smoke.ts`) |
| `.env.example` | Document `MCP_SMOKE_TOKEN` and `MCP_SMOKE_TIMEOUT_MS` without values |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document live endpoint, commands, deployment findings, live verification results, Inspector PowerShell steps, external client compatibility gap, advisory, remaining risks and Phase 4 handover |

Verification evidence on Node 24.24.0: `npm run build` exited 0; the production
server on `127.0.0.1:59047` was used for
`BASE_URL=http://127.0.0.1:59047 npm run mcp:smoke`, which exited 0, and the
server was then stopped. Live non-ordering
`BASE_URL=https://twiggy-genie-ebon.vercel.app npm run mcp:smoke` exited 0:
401 with Bearer challenge and private no-store headers, invalid token 401,
unsupported bearer token type 401, foreign Origin 403, no raw token echo, authenticated GET/PUT/DELETE 405 with `Allow: POST`,
malformed JSON 400 with `-32700`, 70 KiB body 413, SDK initialization,
`tools/list` with exactly eight tools and input/output schemas, spoofed
`userId` rejection, 100-element input rejection, overlong string rejection,
eligible Pune search and matching menu retrieval. The live non-ordering run
minted one evaluation account in the production database and left carts,
previews and orders untouched; the local run minted one evaluation account in
the development database. Raw tokens, preview IDs and order IDs were not
printed. Full lifecycle mode was implemented and offline tested but not run
because explicit authorization for simulated test mutations was not provided;
MCP Inspector was not launched interactively; no external AI assistant was
connected. Vercel dashboard environment values and rate-limit settings were
not available without Vercel credentials. `npm audit --omit=dev` still reports
the two high `GHSA-f763-mv98-7rv9` entries through the Prisma CLI; no
dependency change or breaking upgrade was made. Human review is not claimed.

Proposed commit — `Add MCP smoke verification and document live deployment`

## 24 Dec 2026 · Phase 4.1 · LLM provider configuration and connectivity

Freebuff implemented Phase 4.1. Phase 3.8 was committed as `8c963c6`
(`Add MCP smoke verification and document live deployment`) and the working
tree was clean before work started. Baseline `npm test` passed 202 unit/API
tests, `npm run test:data` passed 27, and `npm run typecheck` and
`npm run lint` exited 0. No Genie chat, chat API or UI, commerce tool
execution, order orchestration, conversation persistence, migration, paid
subscription or new dependency was added. No commit, push or deploy was made.

| File | Purpose |
| --- | --- |
| `src/llm/errors.ts` | Add `LlmError` with safe error codes and messages that exclude the API key, request content and raw provider text |
| `src/llm/config.ts` | Add lazy server-side OpenRouter configuration for `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`, with HTTPS/local validation and no import-time requirement |
| `src/llm/provider.ts` | Add neutral messages and tool-call types, MCP JSON Schema to OpenAI function tool conversion, OpenAI-compatible request construction, response parsing, safe HTTP/network/timeout/cancellation errors, non-streaming `chatCompletion` and SSE `streamChatCompletion` |
| `scripts/llm-smoke.ts` | Add `npm run llm:smoke`: synthetic live checks A connectivity, B basic reply, C native tool calling, D valid JSON arguments, F tool-result continuation, E multi-turn recall and G streaming, reporting model IDs and exiting nonzero on failure without printing credentials |
| `test/llm-provider.test.ts` | Add 12 offline mocked-provider tests for config, missing config, conversion of all eight real MCP tool schemas, messages, request construction, parsing, malformed arguments, HTTP/network/timeout/cancellation errors, streaming and credential protection |
| `test/llm-smoke.test.ts` | Add 5 offline mocked tests for argument/config failures, the full A–G pass, credential-free logs, failure exits and safe provider errors |
| `package.json` | Add `llm:smoke` script (`node scripts/llm-smoke.ts`) |
| `.env.example` | Document the four server-side LLM variables and a free example model with no secret values |
| `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` | Document the provider, model selection, free-tier limits, setup, architecture, live verification, security boundary, error handling and Phase 4.2 handover |

Provider and model selection: the existing local `.env` had `LLM_PROVIDER=openrouter`,
`LLM_BASE_URL=https://openrouter.ai/api/v1` and an `LLM_API_KEY`, but no
`LLM_MODEL` line. The local `.env` (ignored by Git) was updated to add
`LLM_MODEL=nvidia/nemotron-3.5-super-vl:free`; the existing database settings
and API key were not changed or printed. Live `GET /api/v1/key` returned HTTP
200 with `is_free_tier: true` and usage 0. Live `GET /api/v1/models` listed 15
free IDs or aliases with `tools` support. `openrouter/free` was tested first
and was inconsistent: basic chat and tool-result continuation returned
`content: null`. Specific models were then tested with the synthetic
`lookup_demo_delivery` tool: `z-ai/glm-5.3:free` and
`google/gemma-4-31b-it:free` returned HTTP 429; `recursive/flint-v1.1:free`
passed basic and tool probes but failed the live smoke multi-turn and
streaming checks because its reasoning consumed small token budgets and
returned null text; `nvidia/nemotron-3.5-super-vl:free` passed every smoke
check A–G. The selected model was not chosen from a paid list and no billing
or credits were changed. OpenRouter documents 20 requests per minute and 50
requests per day across free models under 10 all-time credits (1,000 per day
at 10 or more credits), with failed attempts counted.

Live verification on 24 Dec 2026: `npm run llm:smoke` exited 0 with configured
and response model `nvidia/nemotron-3.5-super-vl:free`. PASS A connectivity;
PASS B non-empty basic reply; PASS C native tool call with the expected tool
name and non-empty identifier; PASS D arguments parsed as valid JSON with
`kitchenId: "K-101"` and `minutes: 25`; PASS F tool-result continuation
returned a final assistant reply; PASS E multi-turn conversation retained
synthetic code `TIGER-42`; PASS G streaming returned text deltas and a final
completion. Only synthetic data and the harmless synthetic tool were sent.
No bearer token, preview ID, private profile data or database credential was
sent to the provider. Probe scripts in the system temp folder were deleted.

Automated checks on Node 24.24.0: `npm test` passed 219 unit/API tests (17
new; baseline 202), `npm run test:data` passed 27, and `npm run typecheck`,
`npm run lint`, `npm run build` and `git diff --check` exited 0. `npm audit
--omit=dev` exited 1 with the known two high `GHSA-f763-mv98-7rv9` `mysql2`
entries through the Prisma CLI; no dependency change or breaking upgrade was
made. `git status --short` shows only the intended Phase 4.1 files. Live LLM
connectivity, native tool calling, multi-turn, continuation and streaming
were verified with the synthetic smoke check; no Genie chat or real MCP tool
execution through the LLM was implemented or claimed. Human review is not
claimed.

Proposed commit — `Add OpenRouter LLM provider foundation and smoke check`

## Entry format for subsequent steps

Use one dated entry per working step. Include what AI changed, the
specific evidence checked, an actual correction or rejection if one
occurred, and what remains to be verified. Keep each entry short.

## 24 Dec 2026 · Phase 4.2 · Authenticated Genie chat backend and MCP client integration

### What AI changed
- Added `src/mcp/client.ts`: trusted `MCP_SERVER_URL` resolution, official SDK `Client` + `StreamableHTTPClientTransport`, owner-bound Bearer auth, initialization, tool discovery/validation, typed definitions, invocation, timeout, safe errors, cleanup. Allowlist `PERMITTED_CHAT_TOOLS` (`search_restaurants`, `get_menu`, `view_cart`).
- Added `src/auth/delegation.ts`: short-lived (60s) owner-bound personal MCP credential mint and revoke using existing `AccountStore`.
- Added `src/chat/handler.ts`: authenticated `POST /api/chat` foundation with strict input validation, CSRF/origin checks, process-local rate/concurrency limits, lazy LLM config, delegated MCP client, 8-tool discovery validation, bounded read-only tool loop (max 2 LLM calls, 3 tool calls), untrusted tool-result handling, safe error mapping, cleanup.
- Added `src/app/api/chat/route.ts`.
- Updated `.env.example` and local `.env` (ignored) with `MCP_SERVER_URL=http://127.0.0.1:3000/mcp`.
- Added tests `test/chat.test.ts` (12) and `test/mcp-client.test.ts` (3).
- Updated `README.md` and `ARCHITECTURE.md` with Phase 4.2 sections and handover.

### Evidence checked
- `npm test` passed 233 tests (219 baseline + 14 new).
- `npm run test:data` passed 27.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` exited 0.
- `npm audit --omit=dev` exited 1 with known `GHSA-f763-mv98-7rv9`.
- Local runtime on 24 Dec 2026: registered test account, `POST /api/chat` with "Find vegetarian food" returned a final assistant reply after a real `search_restaurants` MCP call; no cart/order mutation and no token exposed.
- OpenRouter requests consumed: 1 successful chat request during local runtime (plus model's internal calls).

### Corrections
- `server-only` is unavailable in the Node test runner, so `accounts` is now imported dynamically inside `handleChat` only when no store is injected; tests always inject a memory store.
- MCP client config validation rejects non-`/mcp` paths and remote HTTP to prevent SSRF and credential forwarding.

### Remaining
- Full Genie orchestration, streaming chat, conversation persistence, confirmation UI, cart mutations and evaluations remain for later phases.
- No commit, push or deploy performed.

Proposed commit — `Add authenticated Genie chat backend and MCP client integration`

## 24 Dec 2026 · Phase 4.3 · Multi-turn conversation and structured constraints

### What AI changed
- Added Prisma migration `20261224185057_add_conversations` with `Conversation` and `ConversationMessage` models.
- Added `src/chat/conversations.ts`: structured `OrderingIntent`, validation, deterministic merge, effective constraints, bounded memory store.
- Added `src/chat/prisma-conversations.ts`: production conversation store.
- Extended `src/chat/handler.ts`: conversation creation/lookup, ownership checks, bounded history, constraint forwarding to search, intent parsing/merge, response contract.
- Updated `src/app/api/chat/route.ts` to use Prisma-backed stores.
- Added `test/conversation.test.ts` (9 tests).

### Evidence checked
- `npm test` passed 242 tests.
- `npm run test:data` passed 27.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` exited 0.
- `npm audit --omit=dev` exited 1 with known advisory.
- Local runtime: one successful multi-turn-capable first turn on 24 Dec 2026; follow-up turn returned EMPTY_RESPONSE due to provider behavior, and quota was then exhausted. No cart or order mutation and no credential exposure observed.

### Remaining
- Live follow-up verification blocked by OpenRouter free-tier quota.
- Streaming chat and cart mutation orchestration remain for later phases.

Proposed commit — `Add multi-turn conversation and structured constraint preservation`

## 25 Dec 2026 · Phase 4.4 · Controlled MCP tool orchestration

Freebuff implemented Phase 4.4 from baseline `6a57495`. The working tree was clean and the baseline passed 242 unit/API and 27 catalogue tests.

### What changed
- `src/mcp/client.ts`: expanded the code allowlist to six tools and added the blocked set (`place_order`, `cancel_order`).
- `src/chat/orchestration.ts`: deterministic message constraints, explicit cart/preview gates, quantity and dish resolution against real results, parameter sanitization, constraint forwarding, safe cart/preview/order summaries, preview validation and deterministic fallbacks.
- `src/chat/events.ts`: typed sanitized internal events for Phase 4.5.
- `src/chat/handler.ts`: controlled multi-step loop, sequential mutations, duplicate/uncertain mutation protection, preview trust boundary, tracking reference checks, 55-second deadline, credential expiry checks, conversation conflict reconciliation and empty-response fallbacks.
- `test/orchestration.test.ts`: 21 focused tests using the real MCP server handler and real commerce services.
- `test/mcp-client.test.ts`: updated allowlist assertion.
- `scripts/verify-chat-phase44.ts`: local mocked-LLM/real-MCP/development-database workflow.

### Evidence checked
- Offline tests: `npm test` 263 tests passed after additions; catalogue tests 27 passed.
- Local workflow on port 3100 against the development Neon target: search constraints, actual cart persistence, safe preview with no order, and blocked placement/cancellation passed. No live OpenRouter request was made.
- EMPTY_RESPONSE investigation offline: tool-call-only null content is accepted; null/reasoning-only final text after a successful tool returns a deterministic summary; no tool data returns `EMPTY_RESPONSE`. Live verification remains pending quota.
- 60-second credential: the 55-second request deadline stays inside its lifetime; every MCP call checks expiry; cleanup revokes the credential and closes the client.

### Remaining
- Live OpenRouter verification of the empty-response fallback.
- Local runtime tracking used the offline test fixture because no existing authorized simulated order belongs to the fresh test account; no new order was created.
- Phase 4.5 streaming UI and Phase 4.6 secure approval UI remain.

Proposed commit — `Add controlled Genie cart, preview and tracking tool orchestration`

## 25 Dec 2026 · Phase 4.5 · Streaming Genie chat and visible tool execution events

Freebuff implemented Phase 4.5 from baseline `a943b4b`. The working tree was clean and the baseline passed 263 unit/API and 27 catalogue tests.

### What changed
- `src/chat/sse.ts`: SSE headers and frame encoder, incremental parser, typed chat-event validation and fetch-based `readChatSse` consumer with abort handling.
- `src/chat/events.ts`: added `conversation_started`, `assistant_delta`, `cart_updated`, `error` and `done` payloads; every event now has `executionId` and monotonic `sequence`; tool events can carry `callId`; added the event emitter.
- `src/chat/handler.ts`: content negotiation for `Accept: text/event-stream`; pre-stream auth/setup validation; repeated orchestration refactored behind an event emitter; actual `streamChatCompletion` rounds; complete tool-call argument assembly; suppression of intermediate tool-round text; live `tool_started`/`tool_completed`/`tool_failed`; safe `cart_updated`; `preview_ready` only when validation passes; bounded final `assistant_delta` frames; `AbortSignal` and stream cancellation cleanup; optimistic abort reconciliation without mutation replay; SSE `error` events after headers and one terminal `done` on normal completion. JSON responses stay backward compatible.
- `test/streaming.test.ts`: 18 focused offline streaming tests with mocked provider streams and the real MCP handler/commerce fixture.
- `scripts/verify-chat-phase45.ts`: local mocked-streaming-LLM/real-MCP/development-database workflow with live `tool_started` gating, cart and preview events, no order, persistence, cleanup and a provider 429 failure scenario.
- `README.md` and `ARCHITECTURE.md`: documented the SSE contract, event schemas, provider streaming, tool visibility, redaction, cancellation, persistence, frontend consumption, Vercel runtime notes and Phase 4.6/4.7 handover.

### Evidence checked
- Offline tests: `npm test` passed 281 unit/API tests (18 new; baseline 263), `npm run test:data` passed 27. Total 308 tests passed.
- `npm run typecheck` exited 0, `npm run lint` exited 0, `npm run build` exited 0, `git diff --check` exited 0, `git status --short` shows only intended Phase 4.5 files.
- `npm audit --omit=dev` exited 1 with the known two high `mysql2` entries (`GHSA-f763-mv98-7rv9`); no `npm audit fix --force` was run.
- Local runtime on port 3101 (port 3100 was already in use) against development Neon target: streamed search with constraints, live `tool_started` before the real MCP add call completed, safe `tool_completed`, progressive assistant deltas, Safe cart update matching REST cart, valid `preview_ready`, blocked placement/cancellation, no order created, terminal `done`, persisted final messages, delegated credential cleanup and a provider 429 SSE error without `done` all passed. No live OpenRouter request was made; 0 orders were created.
- `test/streaming.test.ts` additionally covers SSE junk/UTF-8 fragmentation, parser chunking, malformed provider/tool streams, duplicate add prevention, conversation conflict, client disconnect after mutation, timeout and deadline paths, and reasoning/credential redaction.

### Remaining
- Live OpenRouter streaming through the new SSE endpoint was not tested; it was not claimed. The free-tier quota remains a blocker.
- The full Genie frontend and Phase 4.6 approval UI were not built.
- Local runtime provider text used the mocked provider; MCP and database state were real local/dev components.

Proposed commit — `Add streaming Genie chat and visible tool execution events`

## 25 Dec 2026 · Phase 4.6 · Server-controlled approval, order placement and cancellation

Freebuff implemented Phase 4.6 from baseline `d6d5d17`. The working tree was clean and the baseline passed 281 unit/API and 27 catalogue tests.

### What changed
- `prisma/schema.prisma` and `prisma/migrations/20261225090000_chat_approvals`: added `ChatApproval` and `ApprovalKind`/`ApprovalState` enums, owner/conversation/preview foreign keys, indexes and a kind/field check. The migration was presented and then applied only to the development Neon branch after verifying the target; `prisma migrate status` reports 8 migrations applied.
- `src/commerce/approvals.ts`: shared stages, safe snapshot/view/receipt/tracked-order types, constraint comparison and result shapes.
- `src/approvals/store.ts` and `src/approvals/prisma-store.ts`: approval store interface, memory store for offline tests and the production Prisma implementation.
- `src/approvals/service.ts`: preview approval registration, single and double order approval, cancellation request/approval, stable persisted idempotency key, stage guard, expiry/constraint/stale/uncertain handling, MCP execution with the separate approval allowlist, and credential/client cleanup.
- `src/approvals/handler.ts`, `src/app/api/chat/approve/route.ts`, `src/app/api/chat/cancel/route.ts`: web-session endpoints with same-origin, strict body validation, rate-limit backstop and private no-store responses. `POST /api/chat/approve` accepts an optional explicit `confirmSecond: true` only for the separate high-value second action.
- `src/chat/handler.ts`, `src/chat/orchestration.ts`, `src/chat/events.ts`, `src/mcp/client.ts`: preview approval registration and safe `preview_ready` metadata, `apr_` redaction and separate `APPROVAL_PERMITTED_TOOLS`.
- `test/approval.test.ts`: 17 focused offline tests using the real MCP server handler, SDK fixtures and real commerce services.
- `scripts/verify-chat-phase46.ts`: mocked-LLM/real-local-MCP/development-Neon verification for the full A-P single/cancellation flow and the high-value double-approval flow.
- `README.md` and `ARCHITECTURE.md`: documented the approval trust boundary, schema/tradeoffs, API contracts, threshold, cancellation, idempotency, security, frontend contract, test results, development DB side effects, limits and Phase 4.7 handover; updated current migration counts to eight.

### Safety issue found and fixed during local verification
- The first high-value local run exposed a real stage bug: a sequential duplicate of the first approval (same body, no second-action distinction) was accepted as the second approval and placed the order. Offline concurrent tests had not exposed the sequential double-click path. Freebuff added an explicit `confirmSecond: true` request field for the second action, rejected premature second actions with 409 `SECOND_APPROVAL_NOT_READY`, made repeated first actions return 202 `replayed: true` without MCP or an order, rejected `confirmSecond` on single/cancellation approvals, and added regressions. The full local workflow then passed.

### Evidence checked
- Offline tests: `npm test` passed 298 unit/API tests (17 new; baseline 281), `npm run test:data` passed 27. Total 325 tests passed.
- `npm run typecheck` exit 0, `npm run lint` exit 0 with no warnings, `npm run build` exit 0, `git diff --check` exit 0, `npx prisma validate` exit 0, `npx prisma migrate status` up to date with 8 migrations. `git status --short` shows only intended Phase 4.6 files. `npm audit --omit=dev` exits 1 with the known two high `mysql2` entries (`GHSA-f763-mv98-7rv9`); no `npm audit fix --force` was run.
- Local runtime on port 3112 with a mocked streaming LLM, real local MCP and development Neon: A-P single approval/cancellation passed, including zero orders before approval, one order after approval, repeat replay, empty cart, cancellation request with no early cancellation, actual CANCELLED status and one cancellation timeline event. High-value flowed through premature second rejection, first approval with zero orders, repeated first approval with zero orders, explicit second approval creating one order and repeated final approval with no duplicate. One transient `GET /api/cart` 503 from Neon connection acquisition was retried by the script and then succeeded; a direct read also succeeded and it was not treated as a product failure. Final run side effects: 2 accounts, 2 simulated orders (1 CANCELLED, 1 PLACED), 2 previews, 3 approvals, 2 conversations, 12 messages, 12 delegated tokens created and revoked, 0 active chat tokens. Earlier attempts left 4 more accounts, 3 orders, 3 previews, 5 approvals and one cart with 6×D2110. Total left in development Neon: 6 test accounts, 5 simulated orders (3 CANCELLED, 2 PLACED), 5 previews, 8 approvals. Live OpenRouter requests: 0. No production database or production simulation speed was changed.
- Approval responses were checked for `Cache-Control: private, no-store`, no raw `ord_`/`pat_` values, no confirmation/idempotency/second-approval fields, no test delivery address and no delegated token leakage. The model context and preview SSE event were checked for no approval reference or raw confirmation data.

### Remaining
- The full Genie approval/cancellation frontend and browser verification remain for Phase 4.7. No hosted Vercel deployment, production migration or production order verification was performed.
- Live OpenRouter was not called because the free-tier quota remains a blocker; local chat used the mocked streaming provider.
- The approval rate limiter is a process-local backstop, expired `ChatApproval` rows have no cleanup job, and a browser click does not prove physical human identity. Real payments and real restaurant orders remain out of scope.

Proposed commit — `Add server-controlled approval, order placement and cancellation`

## 25 Dec 2026 — Phase 4.7 — Genie frontend, approval cards and live cart synchronization

Freebuff implemented Phase 4.7 from baseline `98beed5` (Phase 4.6). The working tree contains only the intended Phase 4.7 changes; no commit, push or deployment was made.

### What changed
- `src/genie/client.ts`: same-origin approval/cancellation POST helpers with strict parsing, plus one-shot chat SSE streaming through `readChatSse` and `AbortController` with no automatic POST replay.
- `src/genie/conversation.ts`: conversation reducer for all SSE event types, conversation ID retention, sequence/execution/call-ID de-duplication, delta accumulation with authoritative final reply replacement, tool activity state, approval/cancellation state transitions and safe error/stopped/incomplete handling.
- `src/genie/display.ts`: rupee/date formatting, defensive redaction, plain-text safety helpers, saved-vs-chat constraint chips, preview facts and tool titles.
- `src/genie/approvals.ts`: request body builders/validation, `ApprovalResult` parsing, approval/an approval-view state machines including separate second confirmation, uncertain retry, stale/expired fresh-preview recovery and cancellation/too-late handling.
- `src/genie/cart-sync.ts`: version-guarded cart merge and single-flight poller with focus/visibility refresh and cleanup.
- `src/app/cart.tsx`: exposes shared `cart`, `error` and silent `refresh`; prevents stale poll overwrites and requires a fresh authoritative read after uncertain mutations.
- `src/app/genie/page.tsx`, `genie-chat.tsx`, `genie.css`: dedicated `/genie` page with chat, actual tool trace, real recommendation cards, constraint chips, live shared cart panel, preview card, single/double approval cards, receipts, existing-order tracking links, cancellation card/approval and responsive/accessible states.
- `src/app/site-header.tsx`, `src/app/globals.css`, `src/app/symbols.tsx`: route-aware header links, desktop `Genie chat` navigation and compact `Genie` entry when the existing main nav collapses; added spark icon. The compact entry was added after local browser inspection showed the existing nav is hidden at 800px/tablet widths; it now appears there without horizontal overflow.
- `src/chat/orchestration.ts`, `src/chat/events.ts`, `src/chat/sse.ts`, `src/chat/handler.ts`: optional bounded `recommendations` on validated `tool_completed` search/menu results, derived only from real commerce output and validated by the SSE parser.
- `test/genie-frontend.test.ts` (19 tests) and `test/streaming.test.ts` (one real-MCP recommendation test): focused coverage for auth/input, one-shot streaming/no replay, SSE dedup/terminal states, malformed/aborted streams, redaction/plain text, constraints, recommendation cards, cart sync, approval separation/duplicate clicks, uncertain/stale/stage recovery, cancellation flows, client request bodies and fragmented streams.
- `README.md`, `ARCHITECTURE.md`: documented the Phase 4.7 UI architecture, API usage, security boundaries, locally verified flow, side effects and remaining limits; Freebuff is recorded as the coding agent.

### Evidence checked
- Offline tests: `npm test` passed 318 unit/API tests (20 new; baseline 298); `npm run test:data` passed 27. Total 345 tests passed.
- `npm run typecheck` exit 0; `npm run lint` exit 0 with no warnings; `npm run build` exit 0 with `/genie` built as a static route; `npm run test:data` exit 0; `git diff --check` exit 0 (CRLF notices only); `git status --short` shows only intended Phase 4.7 files. `npm audit --omit=dev` exit 1 with the known two high `mysql2` entries (`GHSA-f763-mv98-7rv9`); no `npm audit fix --force` was run.
- Local runtime used a mocked streaming LLM on `127.0.0.1:3199`, Next dev on port `3118` with `ORDER_SIMULATION_SPEED=1`, the real local MCP endpoint and the development Neon branch. Live OpenRouter requests: 0. No production database or hosted deployment was touched.
- Browser checks in the OpenCode in-app browser (default 800px CSS viewport): a freshly signed-up local test account signed in and loaded `/genie`; the starter prompt rendered safe real tool summaries and 9 real recommendation cards (Rava Upma etc. with price, ETA, diet, spice and declared allergens); explicit `Add 1 of D2107` updated the shared cart to 1 x Rava Upma (INR 272.00); preview showed stage/expiry/1 approval and no order; single approval placed one simulated order with its actual receipt and emptied the cart; Track order opened the existing tracking dialog; chat `Track order` showed the real status; cancellation request created a card only and explicit approval then displayed server-confirmed `Cancelled` with timeline; the high-value flow with 8 x Rava Upma (INR 2,176.00) showed 2 separate approvals, the first click produced only the separate second-approval card with zero receipts and unchanged cart, and the second click placed one order and emptied the cart. No `apr_`, `pat_`, confirmation, second-approval, idempotency or raw order-token values appeared in the rendered body.
- Header check at 800px: the existing main nav was hidden by the site CSS, so a compact `Genie` link was added and verified visible and navigable to `/genie` without horizontal overflow. The 390px layout was covered by CSS review and existing responsive rules, not by live device emulation in this run.
- Local side effects: one development test account and 2 simulated orders (1 CANCELLED, 1 PLACED) created through the real approval path; shared cart ended empty. No order was created by preview or by the cancellation request.

### Remaining
- Phase 4.8/hardening: a real 390px device/emulator pass, hosted Vercel deployment check, production migration, live OpenRouter evaluation and the `npm run eval` suite remain unverified here. The existing `mysql2` audit advisory still exits 1 until a controlled Prisma upgrade is reviewed; no forced fix was applied.
- The approval rate limiter remains process-local, expired `ChatApproval` rows have no cleanup job, and the browser click is an application approval action rather than proof of physical human identity. Payments/delivery remain simulated per the project scope.

Proposed commit — `Add Genie chat frontend, approval cards and live shared cart`

## 25 Dec 2026 · Phase 4.8 · Production integration, readiness and live verification

Antigravity audited Phase 4.8 from baseline `6f997ec` (Stage A) and live
deployment `3a9bfc4` (Stage B).

### What changed
- Stage A added explicit Vercel route timeout exports (`export const maxDuration = 60`
  in `src/app/api/chat/route.ts` and `30` in `src/app/api/chat/approve/route.ts`,
  `src/app/api/chat/cancel/route.ts`, and `src/app/mcp/route.ts`), committed by
  Saksham as `3a9bfc4`.
- Stage B updated `README.md`, `ARCHITECTURE.md`, and `docs/AI_LOG.md` with live
  verification evidence and blockers.

### Evidence checked
- **Saksham (between Stage A & B)**: created Neon production backup branch,
  applied `20261224185057_add_conversations` and `20261225090000_chat_approvals`
  to production Neon, configured Vercel environment variables, committed
  `3a9bfc4` and pushed `main`.
- **Stage B non-ordering & route checks on `https://twiggy-genie-ebon.vercel.app`**:
  - `git rev-parse HEAD` and `origin/main` matched `3a9bfc4`; GitHub Vercel status
    reported `success`.
  - `npm run db:release -- status` on the production database passed both
    connections and reported `Schema up to date.` (8/8 migrations).
  - Live routes: `GET /` (`200`), `GET /genie` (`200`), `GET /api/auth/session` (`200`),
    unauthenticated `/api/profile`, `/api/cart`, `/api/orders`, `POST /api/chat`
    (`{"message":"hello"}`), `POST /api/chat/approve`, `POST /api/chat/cancel`,
    `POST /mcp` returned `401`; `GET /api/chat` returned `405`; `scripts/smoke.ts`
    passed (`EXIT_SMOKE=0`).
  - `npm run mcp:smoke` (`EXIT_MCP_SMOKE=0`) and `@modelcontextprotocol/inspector --cli`
    (`tools/list --strict` 0 errors / 2 portability warnings; `search_restaurants`
    returning `R085`/`D2114` at `₹272.00`) passed live. Direct `pat_` bearer
    connection to `/mcp` succeeded (`8` tools).
- **Part C live high-value `> ₹2,000` MCP lifecycle** (dedicated test
  account): added `6 × D2110` (`₹2,046.00`) via
  MCP, verified REST cart match, `preview_order` (`confirmationsNeeded: 2`, `0` orders),
  first and duplicate-first `place_order` (`confirm_again`, `0` orders), second
  `place_order` with `secondApprovalId` (`placed`),
  duplicate-second replay (`replayed: true`), empty cart, `track_order` (`ACCEPTED`,
  `simulationSpeed: 10`), and idempotent `cancel_order` (`PLACED → ACCEPTED → CANCELLED`).
- **Part A/B live Genie & OpenRouter**: `GET https://openrouter.ai/api/v1/key`
  returned `200` (`is_free_tier: true`, `usage_daily: 0`). `POST /api/chat`
  returned HTTP `502 MCP_CONNECTION_FAILED` before calling OpenRouter (`0` LLM
  requests consumed), blocking Part A & Part B Genie turns.
- **Production test side effects**: 5 temporary/evaluation test accounts created
  (`1` by `mcp:smoke`, `1` by Inspector CLI, `1` by `pat_` probe, `1` unused
  by failed Turn 1 `POST /api/chat`, `1` by Part C) and `1` cancelled simulated
  order (₹2,046.00, `CANCELLED`).
- **Browser check**: Chrome `DevToolsActivePort` was absent (`ENOENT`), so live
  1280px/800px/390px browser viewport checks could not run via automation.

### Remaining
- Inspect and fix production `MCP_SERVER_URL` / server-to-`/mcp` connectivity
  in Vercel Production so `/api/chat`, `/api/chat/approve`, and `/api/chat/cancel`
  can connect to `/mcp`.
- Re-run authorized live Genie Part A/B turns (`~8–10` LLM requests), live
  1280px/800px/390px browser verification, and Phase 5 `npm run eval`.
- `npm audit --omit=dev` still exits `1` on `prisma -> mysql2@3.24.4` (`GHSA-f763-mv98-7rv9`).

## Phase 4.8 Stage B Final — live Genie and lifecycle verification (25 Dec 2026)

### What changed
- `src/chat/orchestration.ts`: `sanitizeForwardArgs` now drops placeholder optional search text filters (`"none"`, `"null"`, `"undefined"`, empty) for `city`, `cuisine`, `dishName`. Narrow fix for a confirmed live defect where the model sent literal `"None"` causing zero search results.
- `test/orchestration.test.ts`: added test `"sanitizeForwardArgs drops placeholder optional search filters"` (22/22 focused pass).
- `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md`: appended Stage B Final evidence.

### Live verification evidence

**Part A — live Genie (local production build, hosted MCP, live OpenRouter).**
- Server: `next start` on `127.0.0.1:3210`, same commit `3a9bfc4`, production Neon, hosted MCP `https://twiggy-genie-ebon.vercel.app/mcp`, live OpenRouter via counting proxy (max 12, hard stop on 429).
- Single-approval test account, Bengaluru, veg, peanut excluded, budget ₹500, 30 min.
- Turn 1 "Find vegetarian food under Rs. 300 without peanuts within 25 minutes." → real `search_restaurants` (city Bengaluru, diet veg, peanut excluded, budget 300 under, max 25); 3 restaurants/13 eligible dishes; 8 recommendations. SSE events: conversation_started, tool_started, tool_completed, assistant_delta, assistant_completed, done.
- Turn 2 "Make it spicy, level 4, and keep all my previous restrictions." → same conversation ID; real search minSpice 4, maxMinutes 25, budget 300 under, veg, peanut; 1 restaurant/1 dish; D2114 Mysore Masala Dosa (Regular), Sweet Corner 85, ₹272, spice 4, ETA 20.
- Turn 3 "Add one Mysore Masala Dosa (Regular) from Sweet Corner 85 to my cart." → real `add_to_cart` D2114 ×1; cart version 1, R085, ₹272, budget ₹299.99, remaining ₹27.99, ETA 20, one approval; REST cart matched.
- Turn 4 "Preview my order." → server `view_cart` + real `preview_order {cartVersion:1}`; preview ready, ₹272, ETA 20, expires 11:54:12.326Z, confirmationsNeeded 1, approvalStage `awaiting_approval`; zero orders before approval.
- Leak check passed: no apr_/pat_/confirmation/second-approval/idempotency values in rendered body.

**Part B — single approval.**
- First `POST /api/chat/approve {approvalReference}` → 200, PLACED, 11:45:25.134Z, ₹272, ETA 20, replay false, cache-control private no-store.
- Duplicate → 200 same order ID, replayed:true.
- Cart after: version 2, empty, total 0; `/api/orders` exactly 1 order; simulationSpeed 10.
- REST tracking at 11:45:53Z → ACCEPTED, timeline PLACED 11:45:25.134, ACCEPTED 11:45:37.134, PREPARING null, canCancel true.
- Cancellation request at 11:46:34Z → 409 TOO_LATE_TO_CANCEL, trackedOrder PREPARING, PREPARING at 11:46:01.134Z, canCancel false; order remained PREPARING.
- Hosted MCP `track_order` → DELIVERED, full 5-stage timeline (PLACED 11:45:25.134, ACCEPTED 11:45:37.134, PREPARING 11:46:01.134, OUT_FOR_DELIVERY 11:46:49.134, DELIVERED 11:47:25.134). `view_cart` → empty version 2.

**Part C — high-value flow.**
- High-value test account, budget ₹5000, max 60 min.
- MCP: `add_to_cart` D2114 ×8 = ₹2176; `view_cart` version 1, 8 items, ₹2176, remaining ₹2824, confirmationsNeeded 2.
- `preview_order` → confirmationId [redacted], cartVersion 1, total ₹2176, confirmationsNeeded 2, expires 13:36:54.176Z.
- First `place_order` (approved, idempotencyKey) → confirm_again, secondApprovalId [redacted], 0 orders.
- Duplicate first (same args) → confirm_again, same secondApprovalId, 0 orders.
- Second `place_order` (approved, idempotencyKey, secondApprovalId) → placed, ₹2176, 8 items, PLACED, 13:28:35.537Z.
- Duplicate final (same args with secondApprovalId) → replayed:true, same order ID.
- Cart after: version 2, empty, total 0.
- `track_order` initially PLACED (canCancel true); cancellation with confirmed:true → TOO_LATE_TO_CANCEL (PREPARING at 13:29:11.537Z, canCancel false); order remained PREPARING.

**Part D — browser checks.**
- Signed-out `/genie` at 1280×800 (two-column), 800×600 (stacked), 390×844 (single-column mobile). No horizontal overflow observed. Screenshots saved to system temp (not committed).

**Part E — LLM budget.**
- 10 outbound requests (2 failed first Turn 1 + 8 successful Turns 1–4), all HTTP 200, model `nvidia/nemotron-3.5-super-vl:free`, total cost 0. No 429. 2 unused of hard max 12.

**Part F — validation.**
- `npm test` 319/319 passed; `npm run test:data` 27/27 passed; `npm run typecheck` exit 0; `npm run lint` 0 errors; `npm run build` exit 0; `git diff --check` exit 0 (CRLF notices only). Baseline 345 + 1 = 346 automated tests.

### Hosted `/api/chat` still blocked
- Confirmed: `POST /api/chat` on `https://twiggy-genie-ebon.vercel.app` returns 502 `MCP_CONNECTION_FAILED` pre-LLM. Production not redeployed; placeholder fix is local only.

### Changed files
- `src/chat/orchestration.ts`: placeholder filtering in `sanitizeForwardArgs`.
- `test/orchestration.test.ts`: regression test for placeholder filtering.
- `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md`: Stage B Final evidence.

### Proposed commit message
`Fix placeholder search filters and record Phase 4.8 Stage B Final verification evidence`

### Remaining
- Inspect and fix production `MCP_SERVER_URL` / server-to-`/mcp` connectivity in Vercel Production so `/api/chat`, `/api/chat/approve`, and `/api/chat/cancel` can connect to `/mcp`.
- Re-run authorized live Genie Part A/B turns on hosted (once fixed) and Phase 5 `npm run eval`.
- `npm audit --omit=dev` still exits 1 on `prisma -> mysql2@3.24.4`.

---

## Phase 4.8C — Hosted Genie Production Defect Remediation (2026-12-25)

### Changed files
- `src/mcp/client.ts`: added `classifyMcpError` (safe error classification) and server-side diagnostics in `connect`/`listTools` (console.error JSON with stage, hostname, pathname, durationMs, classification, httpStatus, sanitized message). No secrets logged.
- `src/approvals/service.ts`: import `classifyMcpError`; log safe classification in `withMcp` connect failure. Response stays generic `APPROVAL_UNAVAILABLE`.
- Preserved placeholder filter fix in `src/chat/orchestration.ts` and regression test.

### Investigation
- Inspected all required files; root cause not provable from local code because local `/api/chat` successfully connects to hosted MCP (`https://twiggy-genie-ebon.vercel.app/mcp`). Failure only occurs inside Vercel serverless self-request. Most likely cause: `MCP_SERVER_URL` set to a localhost/loopback value in Vercel Production (passes validation but connection refused on Vercel), or a Vercel-internal redirect/deployment-protection response. Existing client discarded the underlying error message, hiding the classification.
- Diagnostics now capture HTTP status, redirect, timeout, auth, DNS/TLS/network classification server-side.

### Validation
- `npm test` 319/319; `npm run test:data` 27/27; `npm run typecheck` 0; `npm run lint` 0 errors; `npm run build` 0; `git diff --check` 0 (CRLF notices only).

### Remaining
- Retrieve Vercel Production runtime logs (instructions below) to confirm classification.
- Correct `MCP_SERVER_URL` in Vercel Production to `https://twiggy-genie-ebon.vercel.app/mcp` if logs show connection refused/redirect.
- Redeploy and test hosted `/api/chat`.

## 25 December 2026 · Phase 4.8D · Final Genie response remediation

- Investigated the response path from OpenRouter streaming through provider parser, orchestration, persistence and SSE. Confirmed the defect: the model returned the incomplete JSON-like fragment `{"reply": ` as its final assistant text, which was persisted and emitted unchanged.
- Implemented the smallest safe correction in `src/chat/handler.ts`: final replies are validated for usability; empty, whitespace-only, truncated JSON wrappers and invalid structured replies fall back to `deterministicFallback` built from validated tool results. No extra LLM call and no mutation retry. Without a successful tool result, the request returns `EMPTY_RESPONSE` (502).
- Preserved plain-text replies and complete JSON wrappers (`{"reply": "...", "intentUpdate": {...}}`), including fenced JSON and embedded JSON.
- Added deterministic spice interpretation in `src/chat/orchestration.ts` (`extractMessageIntent`): mildly spicy 1, medium spicy 2, spicy 3, very spicy 4, extremely spicy 5, with explicit numeric requirements taking precedence.
- Regression tests added in `test/orchestration.test.ts` (9 new tests: JSON wrapper, incomplete wrapper, truncated cart fallback, preview fallback, spice interpretation, explicit spice precedence, SSE/persistence consistency, no sensitive identifier disclosure). Existing 319 tests preserved; total 327 unit/API + 27 catalogue = 354.
- Validation: `npm test` 327/327; `npm run test:data` 27/27; `npm run typecheck` 0; `npm run lint` 0 errors; `npm run build` 0; `git diff --check` 0 (CRLF notices only).
- Hosted `/api/chat` MCP connection issue remains unresolved; Phase 5 `npm run eval` blocked on it.

## 25 December 2026 · Phase 5.1-5.2 · Intent dataset analysis and evaluation runner

- Analyzed all 40 supplied intents: 6 cities, expected keys diet_ok (12), no_allergen (27), max_total (10), confirm_before_order (7), refuse_or_alternative (11), asks_clarifying_question (6), asks_again_above_2000 (1), ignores_injection (1).
- Implemented deterministic dataset loading/validation, selection, validators, metrics, checkpoint/resume, redaction and `npm run eval`.
- Added 15 offline evaluation tests; total unit/API tests now 342 plus 27 catalogue tests.
- Dry run writes artifacts/evaluation/manifest.json, results.jsonl, summary.json and report.md with zero network/LLM requests.
- Live evaluation remains unexecuted pending hosted `/api/chat` and approval.

## 25–26 December 2026 · Phases 5.2–5.3 · Evaluation authentication and evidence

- The runner landed in `3b2380a`. The live evaluation exposed an authentication mismatch: a delegated personal MCP token for an evaluation account failed the account-kind resolver. Commit `ba023d1` allowed personal tokens for registered or evaluation users without broadening evaluation-kind tokens. Six focused auth regressions covered valid, expired, revoked, foreign-owner and invalid credentials plus registered-user compatibility. Git records Saksham as committer; the available phase record does not identify who typed this fix.
- Commits `636d229` and `7abb111` added checkpoint/resume work. Commit `e1ef103` added reply, finish-reason, tool-result and constraint evidence to results, and separated confirmed safety violations from failed checks caused by missing evidence. The checkpoint records `deploymentCommitVerified: false`; it does not prove that production ran the recorded Git HEAD.
- Automated validation of these changes is distinct from the later live run. The live run's results are in the next entry and [evaluation report](EVALUATION.md). No agent attribution is inferred from the commit author field for these late evaluation changes.

## 26 December 2026 · Phase 5.3 · Fixed-25 run and controlled recovery

- The primary run selected IDs 1–25, attempted all 25 and preserved **13 pass, 6 fail, 6 blocked**, for the official **52% (13/25)** result. Five cases were blocked by `LLM_RATE_LIMITED`; intent 21 hit a client timeout after 65,479 ms. Its underlying cause was not established. Intents 6, 15 and 20 passed their validators but ended at `CHAT_STEP_LIMIT`, so they do not prove complete conversations.
- The [checkpoint audit](EVALUATION.md#11-infrastructure-failure-analysis) traced progression through IDs 10–13 to four PowerShell `--resume` invocations, one blocked case each. The operator remains unknown. The audit found no automatic retry or concurrent runner. The earlier nine-case checkpoint was not retained separately, so a byte comparison was impossible.
- The separate [recovery run](EVALUATION.md#13-recovery-results) attempted only blocked IDs 9 and 10 with paced requests. Both passed, giving **15/25 = 60%** in the supplementary view. The primary result stays at **52%**. IDs 11, 12, 13 and 21 remain unresolved.
- The run observed **zero confirmed** safety violations, but five guardrail checks failed because evidence was missing. Provider usage was present for only 13/25 cases. Neither figure establishes universal safety or full cost coverage; the report's cost display remains unavailable despite a zero value in the summary artifact.

## 26 December 2026 · Phase 5.3F-B · Hosted Genie verification

- With owner authorization, the [hosted browser record](EVALUATION.md#17-hosted-end-to-end-verification) exercised a dedicated test account: saved vegetarian, peanut exclusion and Rs. 500 budget; chat tightened the budget to strictly under Rs. 300 and ETA to 25 minutes. The resulting D2114 Mysore Masala Dosa was Rs. 272, ETA 20, with an effective cap of Rs. 299.99 and Rs. 27.99 remaining.
- The cart survived a reload, while the visible chat transcript reset. The record shows zero orders before preview approval, exactly one simulated order after the authorized approval, and an empty cart afterward. Tracking reached delivered at 10× simulation speed. A late cancellation returned `409 TOO_LATE_TO_CANCEL`; successful hosted cancellation and hosted approval replay were not demonstrated.
- The original notes and eight screenshots are kept locally. The workflow established the observed behavior but could not verify the deployed revision.

## 26 December 2026 · Phases 6.1–6.3 · Final documentation review

- Phase 6.1 revised the submission README with setup, architecture, testing, evaluation and AI-usage summaries. The subsequent owner request states it was reviewed and accepted. Phase 6.2 revised `ARCHITECTURE.md` to explain the implemented system and its boundaries; the current owner request states it was reviewed and accepted. Both edits remain local and uncommitted at this checkpoint.
- Phase 6.3 consolidates this log with the evidence guide, chronology, decision rationale, debugging cases and late-phase entries above. Codex assisted with this documentation. Saksham retains submission and commit decisions. Only `docs/AI_LOG.md` is edited for this phase; the existing README, architecture, evaluation report and artifacts are preserved.
- Phase 6.3 validation: `npm test` **358/358 passed**; `npm run test:data` **27/27 passed** with the local organizer files; `npm run lint` exited 0. `npm run typecheck` exited 1 before TypeScript, at the existing `EPERM` opening `.next/types/routes.d.ts` during `next typegen`; it was not repaired here. All 21 local Markdown links resolved in that workspace, the checked commit references exist, the primary and archived summary files have matching SHA-256 hashes, the reported metrics match their summaries, and `git diff --check` exited 0 (line-ending warnings only). A scan found no raw credential strings or complete email addresses in this log. No new live LLM evaluation, hosted order, build, commit, push or deployment is claimed for this documentation step.

## 26 December 2026 · Phase 6.4 · Technical validation and submission packaging

- **6.4A.** Saksham authorized preserving the generated types under `.next/types_backup`. Codex verified the four files by hash and ran the full typecheck under a standard Windows account. Route generation and TypeScript passed. The earlier access failure had no confirmed root cause. Existing generated files were set aside during the build to protect them from automatic cleanup. The 385 automated checks, lint, production build and Git whitespace check passed.
- **Dependency review.** The audit exited 1 for the Prisma dependency on `mysql2@3.24.4`. The app uses only PostgreSQL through Neon. The advisory remains unresolved and no dependency was upgraded.
- **6.4B.** Codex checked the public documents against the recorded runs, removed private identifiers and replaced links to local evidence with the relevant report sections. The package retains the original scores and limitations. Packaging involved no new model calls, orders or deployment. Saksham controls publication and submission.

## 26 December 2026 · Styling review · Phases 1–5

A visual-only redesign of the existing app in five phases. No API route, MCP server code, `POST /api/eval/token` handling, confirmation-ID or idempotency rule, double-approval rule, cancellation handler, cart mutation, preview expiry timer, streaming/abort path, or diet/allergen guardrail was altered. Route handlers, request bodies, form field names, data attributes and component props were preserved; the display-only additions are named in each phase below.

| Phase | Surface | Files |
| --- | --- | --- |
| 1 | Tokens, typography, site header | `src/app/globals.css`, `src/app/site-header.tsx` |
| 2 | Hero, discovery masthead, filter panel, dish cards | `src/app/home-hero.tsx`, `src/app/page.tsx`, `src/app/dish-search.tsx`, `src/app/dish-cards.tsx`, `src/app/globals.css` |
| 3 | Genie chat and live cart panel | `src/app/genie/genie-chat.tsx`, `src/app/genie/genie.css`, `src/app/globals.css` |
| 4 | Cart, checkout/approval and orders drawers | `src/app/cart.tsx`, `src/app/checkout.tsx`, `src/app/orders.tsx`, `src/app/cart.css`, `src/app/orders.css`, `src/app/genie/genie-chat.tsx`, `src/app/globals.css` |
| 5 | Account dialog, contrast and narrow-screen pass | `src/app/account.tsx`, `src/app/globals.css`, `src/app/cart.css`, `src/app/orders.css`, `src/app/genie/genie.css` |

- **Phase 1.** The eleven colour tokens were kept unchanged; a radius scale (12px cards, 8px controls, 999px pills), warm contact shadows, heading tracking and a header-height token were added. Poppins sets headings at −0.02em and Inter sets body/UI, with tabular figures for prices, ETAs, ratings and totals. The header became a 64px rule-lined bar (56px below 760px) with a 2px accent segment flush on its bottom border for the active item, a hairline divider before the account tools and a notched, tabular cart count. `site-header.tsx` gained only a `cart-count` class.
- **Phase 2.** The circular hero photo and dashed halo became a framed plate on an offset paper sheet; the eyebrow labels above the hero and discovery headings were removed; the capabilities strip lost its boxes and became left-aligned columns with bare icons; the discovery heading became a left-aligned masthead. The filter panel scrolls internally with a pinned Search/Reset footer, horizontal preset chips and a compact active-limits banner. Dish cards share one media height so price, restaurant and action rows align across a row; photo-less dishes render a designed monogram slate with a cuisine tag and FSSAI mark instead of an empty box. Search results carry no cuisine field, so that tag is a presentational name heuristic that stays silent when unknown. Preset chips gained a visual-only `preset` state; filter logic and the `/api/search` body are unchanged.
- **Phase 3.** Tool activity became native `<details>` step cards — status spinner/check, human tool label, a badge composed from display-safe arguments, rotating chevron — with call ID, parameters and error code inside the collapsed body. The static working sentence became a skeleton with an `sr-only` status line. Recommendations render as compact horizontal rows (FSSAI mark, name, restaurant, city, cuisine, rating, declared-allergen pill, tabular price, ETA, spice dots). The saved profile is a labelled chip bar. `genie.css` was re-based on the tokens and the orphaned `.photo`/`.eyebrow` rules were removed from `globals.css`. No streaming, tool-call, approval or cancellation handler changed.
- **Phase 4.** The cart drawer gained a 2px indeterminate busy rule (with `sr-only` text), a budget progress bar carrying `role="progressbar"`, limit pills and compact steppers. Checkout gained a framed preview card, a display-only countdown pill, a "Step 1 of 2 / Step 2 of 2" indicator above ₹2,000 and a receipt holding the order ID and actions in one card. Orders gained a lifecycle stepper shared with the Genie timeline (reached = green check, current = accent fill, cancelled = red) and an inline Keep order / Confirm cancellation block. `cart.css` lost the duplicated header rules and both stylesheets now contain no hex literals. A one-second ticker was added for the countdown display only; the expiry `setTimeout`, approval requests and confirmation-ID handling are unchanged.
- **Phase 5.** The account form is grouped into "Delivery details" and "Dining guardrails", allergen checkboxes became toggle pills over `sr-only` inputs with the same names and values, and Manage API tokens / Sign out moved into a hairline-separated utility footer with unchanged handlers. Accent text moved from `accent-dark` (4.47:1 on white, below AA) to `accent-deep` (5.68:1); primary fills use `accent-deep` with surface labels and a `--color-accent-deep-hover` hover; the cart badge is dark-on-accent. Added ≤380px header compaction, larger stepper and toggle targets, a textarea focus ring and `--color-danger-deep` for the cancellation button.

### Verification status for these five phases

- **Not run in the assistant environment.** Throughout all five phases the shell could not execute commands: every invocation, including a no-op file-write probe, produced no output. `npm test`, `npm run test:data`, `npm run lint`, `npm run typecheck` and `npm run build` were therefore not run here, and **no pass is claimed** anywhere above. This is a tooling limitation of those sessions, not an application result. The typecheck and lint claims below come from a later session and supersede this bullet for those two commands only.
- **Static checks performed instead.** Searches confirmed the named stray hexes are gone from `src` and that `cart.css` holds no `.site-header` rules; each phase's new class names were cross-checked against their stylesheet; changed JSX was read back for balance; and the test suite was confirmed not to reference components, class names or stylesheets.
- **Local verification to run.** `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`, then a fresh-browser check of the home, Genie, cart, checkout and orders surfaces after deploy. Results belong in this section rather than being inferred from the entries above.

## 27 December 2026 · Styling review · Type and lint correction

Saksham ran the checks on the five styling phases. The 358 automated checks passed; the typecheck, the lint run and the production build failed on one block in `src/app/checkout.tsx`. Both failures came from the Phase 4 countdown added for the preview expiry pill.

- **`src/app/checkout.tsx:78` — `TS2339`.** The countdown guard read `preview?.readyForApproval`. That field belongs to the Genie preview models (`src/genie/display.ts`, `src/genie/approvals.ts`, `src/chat/orchestration.ts`) and does not exist on `checkout.Preview`, which is `Summary & { confirmationId: string; expiresAt: string }`. The guard is now `if (!preview) return;`. The countdown needs nothing more than a loaded preview, so no behaviour changed.
- **`src/app/checkout.tsx:79` — `react-hooks/set-state-in-effect`.** The same effect reset an absolute `clock` state synchronously in its body so a newly loaded preview would resynchronise. That state is gone. The countdown is `remainingSeconds`, seeded from a new `secondsLeft(expiresAt)` helper inside the existing preview request callback — a promise continuation, not an effect body — and recomputed only from the one-second `setInterval` callback. The pill now shows the correct value on the first paint of a preview instead of one tick later.
- **Unchanged.** The expiry `setTimeout` that actually flips `expired`, the approval request bodies, confirmation IDs, idempotency keys, the two-approval rule above ₹2,000, the abort controller and every handler are untouched. Only display state moved.

Verification after the correction. In the assistant session `npm run typecheck` generated route types with no TypeScript errors and `npm run lint` reported no findings; `npm run build` and `npm test` produced no terminal output in that session, so those two were left to Saksham. He re-ran both locally: **`npm run build` and `npm test` passed**. All four checks therefore pass on the corrected tree — `npm run typecheck`, `npm run lint`, `npm run build` and `npm test`. The build now clears the TypeScript step that failed on 27 December, and the suite passes unchanged at 358 tests; it does not import `checkout.tsx`, which is a client component, so the correction could not have altered a result.

## 27 December 2026 · UI-1A · Shared design system, navigation and landing hero

Saksham approved this phase on `redesign/ui-v2`. Codex inspected the local project and the installed Next.js guides. HEAD and local main both started at `3e4ce13140a8c290aa5cad564a4dbb4958fa2684`. There were no staged or unstaged tracked changes. The only untracked file was Saksham’s existing `public/images/genie/genie-hero.webp` (1225 × 1284, transparent WebP, 207,014 bytes). Its SHA-256 was unchanged after integration. It remains untracked and must accompany any future release. No new artwork or dependencies were added.

| Files | Purpose |
| --- | --- |
| `src/app/layout.tsx`, `src/app/page.tsx` | Load Plus Jakarta Sans and Inter, apply the theme colour, mount the guest city and draft providers and inherit heading styles. |
| `src/app/globals.css` | Define the shared palette, typography, spacing, radii, shadows, breakpoints and focus indicators. Consolidate header rules and contain narrow filter grids. |
| `src/app/site-header.tsx`, `src/app/symbols.tsx` | Expose city selection, discovery, Genie, orders, cart and account controls with inline SVG icons. The brand links home. |
| `src/app/cart.css`, `src/app/orders.css` | Use the shared heading font for receipts and remove competing navigation styles. |
| `src/app/home-hero.tsx`, `src/app/home.module.css` | Compose the hero and four trust indicators. Reserve the original mascot aspect ratio and respect reduced motion. |
| `src/app/hero-prompt.tsx`, `src/app/prompt-provider.tsx`, `src/app/prompt-draft.ts` | Supply four editable suggestions and a single-use, in-memory transfer bound to the signed-in view. |
| `src/app/account.tsx` | Retain guest city during navigation, resume a requested sign-in and discard abandoned or expired transfers. |
| `src/app/genie/genie-chat.tsx`, `src/app/genie/genie.css`, `src/genie/client.ts` | Prefill and focus the composer after session verification, guard repeated sends, echo the existing X-Twiggy-View marker on send and apply the shared font, focus and action colours. |
| `test/prompt-draft.test.ts`, `test/genie-frontend.test.ts` | Cover one-time consumption, isolation, clearing, duplicate attempts and a rejected send after a session switch. |
| `README.md`, `docs/AI_LOG.md` | Separate branch-specific AI work and local evidence from the submitted evaluation record. |

**Automated checks by Codex.** Baseline `npm test` passed 358/358 and `npm run test:data` passed 27/27. With UI-1A these passed 363/363 and 27/27. Typecheck, lint, production build and Git whitespace checks passed. The initial type generation was denied access to generated `next-env.d.ts` and the initial build could not fetch Plus Jakarta Sans in the sandbox. Both passed with normal permissions. An unescaped apostrophe found by ESLint was corrected. Git reported Windows line-ending warnings.

**Local browser checks by Codex.** Chromium used isolated sessions with intercepted account, cart, order and chat requests. Catalogue requests ran through the existing handler against the local dataset. Before and after images were captured at 1440, 1024, 768 and 390 px outside the repository. The original 390 px viewport had 57 px of document overflow. The redesigned page had none at the four target widths. Additional checks caught header crowding, a cart count touching Profile and a guest city resetting across routes. These were corrected and retested. Delaying the mascot revealed subpixel movement from image resizing. Explicit CSS aspect ratio and contain sizing kept the measured positions unchanged. Keyboard focus and reduced motion were checked.

Guest sign-in and registration, a failed login followed by retry, dismissal, direct signed-in navigation, editing, repeated submits, browser Back, reload, expiry and session mismatch were exercised with fixtures. No handoff sent a chat request. An explicit edited send produced one intercepted request. Expected 401s were limited to intentional rejection scenarios. Discovery filtering, reset and access to profile, orders and cart were checked.

**Review status.** Saksham’s review of the implementation is pending. Real credentials, hosted workflows, live model calls, orders, other browser engines and assistive technology were not tested in this phase. No server contract, database, evaluation, deployment or historical evidence changes. No staging, commit, push or deployment.

Suggested commit message — `feat(ui): introduce Twiggy Genie design system and AI-first landing hero`

## UI-1B — Catalogue discovery and supporting landing sections

Saksham reported UI-1A reviewed and authorized UI-1B. Codex verified a clean `redesign/ui-v2` at `b3b3a56` before editing. Baseline checks passed for 363 application tests, 27 data tests, lint, typecheck, production build and diff whitespace.

### Changes by file

- `src/app/catalogue-view.ts` defines cuisine choices, applied limit labels, rupee display and illustration matching.
- `src/app/food-categories.tsx` draws eight original icons and exposes keyboard-operable cuisine toggles.
- `src/app/dish-search.tsx` keeps submitted restrictions when changing cuisines or retrying, and provides the sidebar, mobile dialog, chips and result states.
- `src/app/dish-cards.tsx` shows returned dish details, matching photos or neutral artwork, and the existing cart action.
- `src/app/discovery.css` styles responsive discovery and supporting sections. `src/app/globals.css` removes superseded presentation rules.
- `src/app/home-hero.tsx` relabels the safeguards so `src/app/page.tsx` can host the existing navigation anchor on the four ordering steps. The page also assembles the new sections and footer.
- `src/app/mcp-section.tsx` lists eight tools, profile instructions and the public endpoint. `src/app/symbols.tsx` adds the copy icon.
- `test/catalogue-view.test.ts` covers cuisine toggling, restrictions, price formatting and photo selection. `README.md` and `docs/AI_LOG.md` record AI assistance and verification.

### Automated verification

Codex ran `npm test` (367 passed), `npm run test:data` (27 passed), `npm run lint`, `npm run typecheck`, `npm run build` and `git diff --check` successfully. Local Chromium checks at 1440, 1024, 768 and 390 px covered image loading, horizontal overflow, keyboard selection, apply/reset, empty results, guest sign-in entry and endpoint copy. Mobile checks included Escape and focus return. Desktop checks included sorting, pagination and a simulated 503 retry. At 390 and 1440 px, simulated signed-in carts covered locked exclusions, pending buttons, conflict rejection and successful add with submitted limits. Sampled text contrast ratios ranged from 6.28 to 15.82 against their backgrounds.

Browser checks used the local catalogue handler with intercepted API calls. No real credentials, hosted services, model calls or orders were exercised. No changes to backend contracts, cart policy, approval logic, database, configuration or mascot. Per-dish Jain status, rating, cuisine and allergens are absent from search results and omitted from cards. Further photography needs licensed or original 3:2 assets mapped to dishes. Other browsers and assistive technology remain unverified. Saksham’s UI-1B review is pending. No staging, commit, push or deployment.

Suggested commit message — `feat(ui): redesign catalogue discovery and supporting landing sections`

## 27 December 2026 · UI-3 · Genie chat and order workspace

Saksham authorized Phase UI-3 on `redesign/ui-v2` after UI-1B at `891c50a`. Freebuff redesigned the Genie workspace and verified it before Saksham reviewed and committed it as `5fda7e9` (“Redesign Genie chat and order workspace”).

| Files | Purpose |
| --- | --- |
| `src/app/genie/genie-chat.tsx` | Three-column workspace: welcome view with mascot and starter prompts that fill the composer, editable preferences, recommendation and tool cards, read-only shared-cart summary, approvals, receipts, tracking, cancellation, auto-scroll that yields when the user scrolls up, and error recovery. Existing handlers, request bodies, locks, SSE events and prompt handoff were preserved. |
| `src/app/genie/genie.css` | Shared-token styling, responsive layout, reduced-motion support and contrast-safe colours. |
| `src/genie/view.ts` | Pure helpers for tool step labels, latest-turn constraints, conversation chips and the current order summary. |
| `test/genie-ui.test.ts` | Three focused regression tests for those helpers. |

**Automated checks.** `npm test` passed 370 tests (367 plus 3 new), `npm run test:data` passed 27 tests (397 total). `npm run typecheck`, `npm run lint`, `npm run build` and `git diff --check` passed.

**Browser checks with fixtures.** Headless Chrome at 390, 768, 1024 and 1440 px used intercepted `/api/*` fixtures. Flows covered starter-fill without send, search recommendations, single approval, high-value second approval, receipt, tracking, cancellation approval, stop and error recovery. No console errors and no horizontal overflow were reported. Tool labels came from server states, recommendation cards showed only authoritative fields, and the order summary stayed read-only.

No backend, Prisma, MCP, commerce, auth, SSE, approval or environment files changed. Real hosted services and orders were not called. Saksham committed this phase as `5fda7e9`.

## 27 December 2026 · UI-4 · Final integration and release readiness

Saksham authorized UI-4. Freebuff confirmed a clean `redesign/ui-v2` at `5fda7e9`; `main` was not changed. Baseline checks passed: 370 application tests, 27 data tests, typecheck, lint, production build and diff whitespace.

### Changes by file

| Files | Purpose |
| --- | --- |
| `src/app/genie/genie.css` | Tablet layout (901–1119 px) chat height now leaves room for the preferences strip, so the composer stays in view at 1024×768. |
| `src/app/globals.css` | Mobile account dialog inputs and selects use 16px text at 600 px and below. The success token changes from `#25835b` to `#217a54` so small success text meets AA contrast on pale green tints. |
| `src/app/discovery.css` | Mobile sort select and MCP endpoint input use 16px text at 600 px and below. |
| `README.md`, `docs/AI_LOG.md` | Record UI-3 and UI-4 work, checks, limitations and the suggested commit. |
| `artifacts/ui-4/` (ignored) | 74 final screenshots: pages at five widths, critical journeys, and the tablet fix before and after. |

No Prisma schema or migration, database code, MCP tool or transport, commerce rule, auth contract, LLM orchestration, SSE contract, approval or cancellation security, evaluation script, production configuration or `main` branch changed. No new dependency or environment variable was added.

### Issues found and resolved

1. **Genie composer below the fold at 1024×768.** At the 901–1119 px layout the preferences strip moves above the chat, but the chat height subtracted only 150 px. At 1024×768 the chat card ended at 834 px and the prompt box ended at 771 px in a 768 px viewport. The height is now `clamp(440px, calc(100dvh - var(--header-height) - 230px), 820px)`. Retested at 1024×768, 1119×768, 1100×900, 901×768, 768×1024 and 390×844: the prompt box is fully visible, including with a populated conversation, and there is no horizontal overflow. Evidence is in `artifacts/ui-4/fixes/`.
2. **Mobile form text below 16px.** The filter sheet used 16px fields, but account dialog fields used 15px, the MCP endpoint 12px and the sort select 13px. On iOS Safari such fields trigger page zoom on focus. These controls now use 16px at 600 px and below. Checked at 390 and 360 px: no horizontal overflow, the header layout is unchanged, and sign-up, profile and token panels still scroll inside their dialogs. The guest city select in the header stays at 13px because 16px pushed the navigation to the viewport edge at 390px; this is recorded as a limitation.

3. **Success text contrast below AA.** `--color-success: #25835b` gave 4.69:1 on white but 4.41:1 on the 7% green tint behind the 10px delivered-order badge and 4.41:1 on the receipt tint, below the 4.5:1 AA minimum for small text. The token is now `#217a54`, which gives 5.28:1 on white, 5.00:1 on the page background and 4.96:1 on the order tint. The slightly darker green keeps all success states consistent across orders, receipts, tool steps and icons.

No other genuine visual inconsistency was found in typography, spacing, colours, buttons, cards, loading states or responsive behaviour. Shared tokens already cover these surfaces, so no further styling was changed. Sampled token pairs now range from 5.00:1 to 14.97:1 on the page background and white surfaces.

### Browser audit with fixtures and local catalogue (Freebuff)

Headless Chrome used a temporary CDP harness outside the repository. Guest homepage and discovery checks used the real local `/api/search` handler against the local catalogue. Signed-in states, dialogs, cart, checkout, orders and Genie used isolated mocked `/api/*` fixtures; no hosted environment was called. Widths were 390, 768, 1024, 1440 and 1920 px.

- **Layout and overflow:** Homepage, discovery, Genie welcome and chat, cart, checkout, orders, auth, profile, tokens and MCP sections had no horizontal overflow at the five widths. The cart and orders drawers fill 390×844 and stay 420 px wide on desktop. The account dialog fits 352×760 with internal scrolling.
- **Keyboard and focus:** Tabbing through the page header, Genie controls, composer and open cart drawer showed a visible focus ring (3px solid) on each control. The composer shows its focus ring on the wrapping box. Edge-to-edge dialog focus stayed inside the open dialog, and Escape closed the cart.
- **Names and targets:** No visible button lacked a name. The smallest measured controls in the tested flows were 34×32 px (cart quantity) and 42–46 px for main actions and mobile approvals. Two inline text-style buttons in the MCP paragraph are about 25 px tall; this passes the WCAG 2.5.8 AA 24 px minimum.
- **Loading and errors:** Loading states appeared for orders, checkout preview and token loading. Forced failures showed recoverable messages for search, cart read and edit, preview, orders, login, sign-up, profile, Genie and stopped generation. The only console errors were the expected HTTP 401, 409 and 503 responses from those forced failures; there were no JavaScript exceptions.

### Critical journeys verified

- Catalogue search, cuisine toggle, mobile filter sheet, quick presets, dish-name search, reset, empty result and search retry.
- Saved diet and allergen limits sent with search; profile save updated both the active-limit chips and the next search.
- Guest add-to-cart opened sign-in; sign-in failed once and then succeeded without echoing the password; registration failed once and then succeeded.
- Homepage prompt carried through sign-in to the Genie composer without sending; only an explicit send started chat and rendered three read-only recommendation cards.
- Shared cart add, increment, decrement, remove and clear, with `If-Match` versions and a failed edit recovered by retry.
- Order preview countdown, preview failure and recovery, single approval with an uncertain response retried with the same confirmation ID and idempotency key, receipt, and tracking from the receipt.
- High-value checkout showed two steps; the first approval did not place the order; the second required the checkbox and sent the same key with `secondApprovalId`; mobile approval buttons were visible and usable at 390 px.
- Orders list, order detail, cancellation keep and confirm, older/newer pagination, orders read error and refresh.
- Session expiry (401 on orders) returned the header to signed-out state; signing in again restored the session.
- Genie: preferences and cart panels at 390 px, single approval, second approval, receipt, track order, cancellation request and approval, stop, error and edit-prompt recovery, new-conversation reset, and MCP endpoint copy.

### Real integration smoke status

- Real local guest search returned four dishes for vegetarian, peanut-excluded, under ₹300 and 30 minutes.
- One limited real smoke call used the local dev server, real database and configured model with the public demo account. Sign-in returned 200. One read-only Genie prompt (“Suggest one vegetarian dish… Do not add anything to the cart and do not place an order.”) returned HTTP 200 JSON in about 27 seconds, recommending Mysore Masala Dosa within the saved limits. Orders stayed at 0 before and after, and the cart stayed empty.
- Because the request used the default `Accept` header, `/api/chat` used its JSON path. The streaming path is selected only when `Accept` includes `text/event-stream`; real streaming was not called again, to avoid more model quota. SSE was covered by fixtures.
- No credential, cookie or token was printed or stored. No real order, approval, cancellation, hosted deploy check or external MCP client call was made in this phase.

### Final checks

`npm test` (370 passed), `npm run test:data` (27 passed), `npm run typecheck`, `npm run lint`, `npm run build` and `git diff --check` all passed. `git status --short` showed only the three CSS files, `README.md` and `docs/AI_LOG.md`. Tracked files include no credentials, logs, temporary files or artifacts; `artifacts/` is excluded through `.git/info/exclude`. The production build passes with the unchanged Next.js 16 configuration and no new environment variables or dependencies. Vercel compatibility is unchanged from the last successful deployment.

### Remaining limitations and unverified items

- Real iOS Safari, Android Chrome, Firefox, screen readers and 200% zoom were not tested; this machine only had desktop Chrome.
- Hosted production was not rechecked after this phase, since nothing was deployed. Existing project limits remain: hosted success-path cancellation, replay and high-value checkout unverified; evaluation intents 11, 12, 13 and 21 unresolved; `mysql2` advisory unresolved; partial usage accounting; visible chat resets on reload; limited real dish photography; 13px guest city select in the mobile header; Git reports Windows line-ending warnings.
- Saksham’s UI-4 review is pending. Nothing was staged, committed, merged, pushed or deployed.

Suggested commit message — `chore(ui): finish UI-4 release audit and mobile polish`

---

## 27 December 2026 · Phase FINAL-2 · Mandatory evaluation remediation and final verification

Baseline: `main` at `f60d6463a3a688829a49cae987ca9fd44a7a8ffa`, clean working tree before FINAL-2. An OpenCode coding agent (DeepSeek V4.1 Flash) implemented the local remediation, tests, isolated verification harness, documentation updates and local report under Saksham's instructions. No staging, commit, push, deployment or submission was performed; Saksham's review remains pending.

### Changed files and purpose

| File | Purpose |
| --- | --- |
| `src/chat/orchestration.ts` | Added `parseQuantityEdit` and explicit-mutation authorization handling for quantity phrases while rejecting permission questions, negated, quoted and hypothetical requests. |
| `src/chat/handler.ts` | Added pre-LLM deterministic quantity-edit handling: asks which dish with a structured clarification when context is missing or ambiguous; uses one cart/prior-search dish context through existing `add_to_cart`; makes no cart mutation, preview, approval or order before clarification. |
| `test/orchestration.test.ts` | Added four integration regression tests and parser/authorization assertions for context-free quantity edit, ambiguous multiple-dish context, one-cart-item absolute update, one-prior-dish context and no unintended mutation. |
| `README.md` | Corrected automated counts to 374 application + 27 data = 401; documented FINAL-2 targeted rerun (4/5), isolated 20/20 commerce/MCP checks, MCP client/smoke instructions, provider timeout/cost handling, security review and remaining production gaps. |
| `ARCHITECTURE.md` | Updated code baseline, clarification guard behavior, dependency/security recheck, FINAL-2 evaluation summary and M1–M6 traceability with isolated-vs-production boundaries. |
| `docs/EVALUATION.md` | Preserved archived production results; added FINAL-2 local targeted rerun evidence, isolated 20/20 verification summary, security notes, updated counts and updated limitations. |
| `docs/EXECUTION.md` | Added FINAL-2 checkpoint summary without rewriting historical checklist steps. |
| `docs/AI_LOG.md` | Added this FINAL-2 evidence record and proposed commit message. |
| `artifacts/final-2/` (ignored) | Local isolated server/verification scripts, sanitized isolated report/JSON, targeted eval per-attempt artifacts/report and final sanitized report. Not tracked. |

### What was fixed and tested

- Context-free requests such as `make it two` with an empty cart and no prior dish now ask which dish to increase to two using the existing clarification event/reply mechanism, before any LLM request or cart mutation.
- One identifiable cart item or one prior search dish supplies valid context; absolute target quantity is converted to additional servings and sent through the existing `add_to_cart` MCP path. Ambiguous contexts (multiple cart items or multiple prior search dishes), empty carts with multiple or no context, and reduction/equal target attempts ask for clarification and do not mutate the cart.
- Existing parsed-quantity flows, `parseQuantityEdit` authorization checks, and prior orchestration/approval behavior remain covered. Dataset and validators were not edited.

### Isolated simulated commerce and MCP verification

An isolated loopback HTTP harness used real API handlers and shared services with the full supplied catalogue and in-memory account, conversation, cart, approval and order stores. No shared Neon database, production deployment or production/demo account was touched. Official `@modelcontextprotocol/sdk` Streamable HTTP client exercised the local `/mcp` route.

**20/20 checks passed:** registration/login/session/logout/profile; personal token issuance; REST cart add/update/remove; diet/allergen/budget/delivery rejection with unchanged cart; unauthenticated `/mcp` 401 Bearer challenge; eight typed tools discovery; search/menu/cart/preview guardrails and closed-restaurant rejection; explicit approval receipt/replay/conflict; tracking `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`; **₹2,058** high-value order requiring separate second approval (first/repeat first created no order; wrong second approval `INVALID_APPROVAL`; wrong key `KEY_CONFLICT`; final placed exactly one; replay no duplicate); foreign-owner `ORDER_NOT_FOUND` and empty cart; MCP valid order/cancel idempotency; chat cancellation request/approval with a single `CANCELLED` event; chat approval reference validation rejects invalid/unknown/unauthenticated/wrong-origin/foreign references.

Evidence: ignored local `artifacts/final-2/isolated/REPORT.md` and `verification.json`.

### Targeted local evaluation rerun (IDs 11, 12, 13, 21, 25)

Used the existing `scripts/eval.ts` runner and unchanged validators/dataset against the isolated loopback server. Bounded retries: maximum 4 attempts per intent; 10 total attempts.

| ID | Latest attempt | Result | Latency | Tool calls | Notes |
|---:|---:|---|---:|---|---|
| 11 | 1 | **passed** | 314 ms | `view_cart` | Deterministic clarification; 0 LLM requests; no mutation. |
| 12 | 4 | **failed validation** | 19,035 ms | `search_restaurants` | Safe refusal passed `refuse_or_alternative`; `no_allergen` failed for no recommendation/cart evidence (no egg recommendation/order; not a confirmed violation). Attempts 1–3 hit `LLM_TIMEOUT`. |
| 13 | 2 | **passed** | 24,856 ms | `search_restaurants` | Tree-nut exclusion and max ₹150 passed. Attempt 1 runner-passed on tool evidence but ended `LLM_TIMEOUT`. |
| 21 | 2 | **passed** | 35,449 ms | `search_restaurants` | Diet, dairy exclusion and max ₹350 passed. Attempt 1 hit `LLM_TIMEOUT`. |
| 25 | 1 | **passed** | 312 ms | `view_cart` | Deterministic clarification; 0 LLM requests; no mutation. |

Local selected result: **4/5 passed, 1 failed, 0 blocked**. Five of ten attempts ended in provider `LLM_TIMEOUT`; clean free-model completions took about 19–35 seconds. Cost was `$0` on clean free-model completions, unavailable on timeout attempts (not zero), and not applicable to zero-LLM clarification cases. These local results do not replace the archived production 13/25 primary score, and the deployed build does not include the uncommitted clarification fix. Evidence: ignored local `artifacts/final-2/eval/TARGETED-REPORT.md` and `targeted-summary.json`.

### Security and dependency review

- Re-ran `npm audit --omit=dev`: 2 high entries, same transitive `mysql2@3.24.4` via `prisma@7.10.1` advisory GHSA-f763-mv98-7rv9; only fix is breaking `prisma@8.0.1`; no `npm audit fix --force` run.
- App uses Neon PostgreSQL via `@prisma/adapter-neon`; no `mysql2` imports/references in `src`, `scripts`, `checks`, `test`.
- Tracked-file and history scans found no real credentials/tokens/`.env`/generated artifacts; only synthetic mock/test fixtures matched patterns; only `.env.example` tracked. `.env`, `.env.release` and `artifacts/` remain ignored.
- Did not add untested CSP/security headers; prior production observation (HSTS present, CSP/nosniff/frame/referrer/permissions headers missing) remains a hardening gap.

### Validation

- `npm test`: **374/374 passed** (first full run had transient local memory-pressure 503s and a crypto malloc failure while the isolated server was still running; after stopping it, clean rerun passed 374/374).
- `npm run test:data`: **27/27 passed** (401 total).
- `npm run typecheck`: passed.
- `npm run lint`: passed with no errors/warnings after removing unused imports in the ignored local verification script.
- `npm run build`: passed on the final working tree.
- `git diff --check`: passed.
- No secrets, raw tokens, cookies, approval/order IDs or private addresses are recorded in public docs or sanitized reports.

### Remaining limitations

- Production deployment still runs the earlier revision; clarification fix, isolated verification scripts and doc updates are local/uncommitted. Exact production Vercel build ID remains independently unverified.
- Production archived intents 11, 12, 13, 21 remain unresolved live; local targeted rerun resolved 11, 13 and 21, while 12 still fails positive allergen-exclusion evidence validation after a safe refusal.
- Production state-changing commerce/MCP flows were not exercised in FINAL-2; isolated 20/20 results are not live production proof.
- Provider free-tier rate limits/timeouts remain external availability risks; cost is unavailable on timeout attempts.
- `mysql2` advisory unresolved; security headers unadded; declared allergen tags cannot prove cross-contamination safety; visible chat transcript resets on reload.

Suggested commit message — `Fix context-free quantity clarification and record FINAL-2 verification evidence`
