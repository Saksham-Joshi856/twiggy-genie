# Twiggy Genie · 22–27 December 2026

Use IST for all dates. The [challenge contract](BRIEF.md) controls the
endpoint names, order states and grading criteria. The implementation
guide controls the sequence below. Stop for review at every working step.

**Current checkpoint · 23 Dec.** Phase 2.6B live HTTP checks and browser
sign-ins passed. Saksham used different accounts in normal and incognito windows.
The guest search returned four matches at 30 minutes and one at 25.
The checkout retry returned the same receipt. Production Neon showed
one ₹272 evaluation order, a consumed preview and no duplicate preview IDs
in the order table. The stored status was PLACED at the time of the query.
A checked box means the acceptance check passed and the owner reviewed it.

**FINAL-2 checkpoint · 27 Dec.** Context-free quantity clarification guard,
regression tests, isolated simulated commerce/MCP verification (20/20 checks)
and local targeted evaluation rerun (4/5: IDs 11, 13, 21 and 25 passed; ID 12
refused safely but failed the unchanged validator's `no_allergen` evidence
requirement) completed locally. `npm test` 374/374, `npm run test:data`
27/27 (401 total), typecheck, lint, production build and `git diff --check`
passed. No production state changes, commit, push or deployment were made.
Production archived intents 11, 12, 13 and 21 remain unresolved live and the
local fix/docs await Saksham's review. See [AI_LOG.md](AI_LOG.md).

## 22 Dec · Commerce API and first live order

- [x] **Setup.** Review AGENTS.md, BRIEF.md, this checklist and AI_LOG.md.
  Keep the existing Next.js instructions and the local implementation.
- [x] **1A. Accounts and personal tokens.** Verified browser sessions,
  evaluation users, personal token creation and revocation, owner isolation
  and the search prompt after sign-out in a different tab. See the
  [review log](AI_LOG.md) for the automated and manual checks.
- [x] **1B. Passwords and demo accounts.** Automated tests covered the
  scrypt upgrade and profile isolation. Saksham verified the repeat seed
  and both demo logins on the development branch.
- [x] **2. Profile.** Verify six cities, address, four diets, seven allergen
  groups, default budget and maximum ETA via GET and PUT. Add a migration
  for missing fields. Apply saved defaults and limits in search and cart.
  Test a broader client request and cross-user reads and edits.
- [x] **3. Cart.** Persist read, add, edit quantity, remove and clear.
  Quote the proposed cart before writing. Preserve the old cart on failure.
  Return total, ETA and structured errors with code, reason and dish ID
  when applicable. Check a mixed restaurant, closed restaurant, peanut
  allergy, denied diet, ETA, and ₹299.99 under versus up to ₹299.99.
- [x] **4. Preview and place.** Freeze items, totals, ETA and destination.
  Bind a single-use confirmation ID to owner and cart version for 10 minutes.
  Enforce explicit approval and a second approval above ₹2,000. Recheck
  current safety and availability. Scope idempotency keys to the customer.
  Test stale previews, expiration, concurrency and safe retries.
- [x] **5. Order simulator.** Calculate status from elapsed time and ETA on
  reads, persist changes and return the timestamp timeline. Include ACCEPTED.
  Support cancellation and test terminal states, ownership and a configurable
  speed multiplier. Document any new setting in .env.example.
- [x] **6A. Production database.** Checked the separate Neon target, pooled
  and direct connections, six migrations, explicit catalogue import and
  demo accounts. Verified production counts independently in SQL.
- [x] **6B. Live HTTP check.** Saksham ran `node scripts/smoke.ts` and
  `node scripts/smoke.ts --place-demo` against the production site.
  Login, logout, search, evaluation token, cart, preview, placement,
  retry, tracking at 10× and cart clearing passed. The shell equivalent
  is `BASE_URL=https://twiggy-genie-ebon.vercel.app sh scripts/smoke.sh --place-demo`.
- [x] **6B. Browser sign-in.** Saksham signed in to separate demo accounts
  in normal and incognito windows. The repeat HTTP check also verified
  search, login, session and logout without placing another order.
- [ ] **Deployment review.** Check the production revision, Node 24.x
  and pooled runtime setting in Vercel. Keep the direct connection for
  local release commands. Keep migrations and seeding separate from the build.

## 23 Dec · Remote MCP

- [ ] Build stateless Streamable HTTP at `/mcp`. Authenticate bearer tokens,
  return 401 and a Bearer challenge for invalid credentials. Keep the
  endpoint directly reachable without a redirect.
- [ ] Add the eight typed tools from the brief. Keep tool output concise.
  Omit user IDs from input. Let account holders copy the URL and mint a
  personal token. Include cancellation in testing.
- [ ] Test all tools locally and live using Inspector, an SDK client in
  `scripts/mcp-smoke.ts` and a real assistant. Redeploy and verify incognito.

## 24 Dec · Genie

- [ ] Connect authenticated `/api/chat` to the same MCP server. Add server-only
  model configuration, usage limits, message limits and bounded tool steps.
- [ ] Stream text and tool events. Render the actual interpreted constraints,
  a readable trace, live cart and a preview with explicit confirmation.
  Test ambiguous requests, follow-up edits and refusal to place prematurely.
- [ ] Reuse Browse, display order status and test the example order on the
  live URL after deployment. Polling alone does not qualify for G3 push.

## 25 Dec · Safety, evaluations and polish

- [ ] Recheck server guardrails at add and place. Explain near misses.
  Preserve unknown allergen data as unknown. Check duplicate placement,
  saved preferences, malicious catalogue text and closed restaurants.
- [ ] Run deterministic MCP checks plus at least 25 official intents end to
  end through the agent. Use `npm run eval` against the deployed application.
  Report failures and all five required metrics. Keep the two suites separate.
- [ ] Finish accessible loading, empty and error states, settings and mobile
  layout at 390 px. Redeploy and verify incognito.

## 26 Dec · Hardening and submission target

- [ ] Freeze features. Test signup through delivery in incognito on the live
  URL. Run HTTP smoke, MCP smoke, evals, tests, lint, typecheck and build.
  Check invalid tokens, expired confirmations, empty carts and long messages.
- [ ] Reconcile README with AI_LOG.md, test logins, feature status, setup and
  eval results. Verify ARCHITECTURE.md, secrets in history, provider spend
  limits and availability through 31 January.
- [ ] Check both links before the owner submits. Prepare three lines within
  600 characters. Target 6 PM IST. Do not lock the links without owner review.

## 27 Dec · Buffer and walkthrough

- [ ] No new features. Address permitted fixes only. Practise search,
  authentication, cart safety, MCP and streamed confirmation from the code.
  Prepare three actual failure stories and rehearse 20 questions one at a time.

For each step, record evidence in [AI_LOG.md](AI_LOG.md). Commit the reviewed
change separately with a message describing its behavior. Use real completion
dates and keep future work unchecked.
