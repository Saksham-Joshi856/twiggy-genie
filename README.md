# Twiggy Genie

Search the official Twiggy Genie v1 menu from a local Next.js application.
Six-city search filters dishes by diet, declared allergens, budget, spice
and estimated delivery time. Ordering and chat are planned.

## Run the application

Use Node.js 24 LTS (24.7.0 or later, tested on 24.24.0) and npm.
The password code uses Node's built-in async Argon2id. Prisma 7.10.1 warns on
Node 26. From the directory containing `package.json`, configure the pooled
`DATABASE_URL` for your seeded development branch in `.env`. See
[Neon connectivity](#neon-connectivity) and the setup below. Before starting the app,
check that your development database has both migrations applied.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The homepage builds without
database access. Each search reads PostgreSQL through the server. The deployed
application needs no raw files. A missing connection produces a retry message.

For seeding, verification, offline catalogue tests and the terminal catalogue
demo, extract the organizer's ZIP locally. Raw data stays out of Git.

```text
data/raw/twiggy_genie_v1/
  restaurants.json
  dishes.json
  intents.json
```

The offline catalogue tests also read `intents.json`. The importer and
verification commands only need the two menu files.

The initial guest search uses the Bengaluru demo point (12.9716, 77.5946). With the
default filters, change the maximum delivery time from 30 to 25 minutes
and press **Search dishes**. Only the ₹272 dosa from Sweet Corner 85 remains.
**Reset** restores the demo. Dish photos are generated illustrations.

## npm scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server with hot reload |
| `npm run build` | Build the production application locally |
| `npm start` | Serve a completed production build |
| `npm run typecheck` | Generate route types and run strict TypeScript checks without emitting JavaScript |
| `npm run lint` | Check source and tests with ESLint |
| `npm test` | Run offline unit, mapping and handler tests without the dataset |
| `npm run test:data` | Check the rules and injected search handler against the official v1 files offline |
| `npm run demo` | Run the synthetic cart example |
| `npm run demo:data` | Run the Bengaluru search in the terminal |
| `npm run db:seed:demo` | Preview the target for the two public test logins without any writes |
| `npm run db:check` | Run a read-only check of each Neon connection |
| `npm run db:seed` | Import the local v1 restaurants and dishes into development Neon |
| `npm run db:verify` | Compare the stored catalogue to the local v1 files in a read-only transaction |
| `npm run db:search` | Compare the running local search API against the offline v1 results |
| `npm run postinstall` | Regenerate Prisma Client manually if needed. npm also runs this during installation. |

## Neon connectivity

Search needs the pooled connection. The connectivity check needs both
Neon connections. Use a local `.env` at the repository root.
If you already have one, keep it. The tracked `.env.example` lists the keys
with empty values. Leave the LLM settings empty for this phase.

| Server variable | Use |
| --- | --- |
| `DATABASE_URL` | Pooled Neon endpoint for the application runtime |
| `DIRECT_URL` | Direct Neon endpoint for Prisma CLI operations, seeding and verification |

Use the pooled and direct settings for the same Neon database. Keep both
values private and out of browser code. Next.js loads them on the server.
The Prisma configuration and standalone check load them quietly with dotenv.

```sh
npx prisma validate
npm run db:check
```

The check verifies the endpoint roles using Neon's standard `-pooler` naming,
runs `SELECT 1 AS ok` through a separate Prisma client for each connection
and disconnects both. It prints a PASS or FAIL for each role and exits
with a nonzero status if either fails. On failure, check that the correct
values are present locally and that network access to Neon is available.

`prisma/schema.prisma` declares PostgreSQL and the client generator.
Normal npm installation generates TypeScript
files in `src/generated/prisma/`, which Git ignores. Generation works without
database credentials. The server-only module `src/lib/prisma.ts` reuses the
runtime client across development reloads. The first validated search
initializes it. Search results and restaurant availability are never cached.

## Development database and catalogue (Phase 1B.3)

The [ten Prisma models](prisma/schema.prisma) and the
[initial migration SQL](prisma/migrations/20261221124032_init_commerce/migration.sql)
are deployed on the development branch of Neon. The v1 catalogue has been
seeded and verified there. An existing seeded branch needs no further import.

The [database design](ARCHITECTURE.md#database-design-prepared-in-phase-1b2)
explains the relationships, approval threshold, cart versions and order
snapshots. Review the SQL alongside the schema. The SQL includes manual
checks and required allergen arrays that must survive future migrations.

For a fresh development branch, privately confirm that both URLs point to
that branch and the same database. Check the branch in Neon before running
any writes. Matching hostnames alone cannot identify production. Inspect
the target schema in Neon and run `npx prisma migrate status` to review
pending migrations.
For a fresh database expect `20261221124032_init_commerce` followed by
[`20261222090000_access_token_kind`](prisma/migrations/20261222090000_access_token_kind/migration.sql).
A seeded Day 1 branch should only have the second migration pending.
Stop on unexpected objects or migrations. Prisma deploy applies **all**
pending migrations. Stop the old app before migrating since new credentials
must specify a kind. Restart it after regenerating Prisma Client.

```sh
npx prisma migrate deploy
npx prisma migrate status
npx prisma generate
npx prisma validate
npm run db:check
```

With an up-to-date development schema and the two local menu files, run
the import explicitly. Installation, build and application startup never seed.

```sh
npm run db:seed
npm run db:verify
```

The seed validates the full catalogue first. It inserts missing IDs, updates
changed rows and skips unchanged rows in one transaction. An unchanged
rerun reports zero inserts or updates. It never deletes extra records.
Verification checks all fields by ID, menu sizes and official v1 totals.
Missing, extra or changed rows cause a nonzero exit. Run `npm run db:verify`
alone for a read-only check. Keep the original v1 files available locally.

## Temporary Prisma dependency override

`@prisma/config` 7.10.1 pins `effect` 3.20.0, which is affected by
[GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
(CVE-2026-121707). The root npm override selects the patched `effect`
3.22.1 only for `@prisma/config`.

Remove the override when a stable Prisma upgrade resolves a patched version
on its own. Regenerate the lockfile with npm, run `npm ci` and check
`npm ls effect`, `npm audit` and `npm audit --omit=dev`. Confirm Prisma
validation, generation, connectivity and the application tests still pass.

## Accounts and evaluation

Open **Sign in → Create account**. For local testing use a made-up address
and a unique test password of 12–128 characters. Choose a city, dietary
preference, budget and allergens. **Profile** lets you edit preferences or
sign out. Registration signs you in. Guests can still search.

The token migration classifies existing credentials by account type.
No repeat seed, new environment variables or packages are required.
Run the local site on localhost
and use HTTPS when hosting it. Browser account mutations require a matching
Origin. Serve the UI and API on the same origin.

| Method and path | Purpose |
| --- | --- |
| POST /api/auth/signup | Register with name, email, password, city, deliveryAddress, diet, allergens and budget in rupees |
| POST /api/auth/login | Sign in with email and password |
| GET /api/auth/session | Read the current name and profile or a null user |
| PUT /api/profile | Replace the signed-in user's city, deliveryAddress, diet, allergens and budget |
| POST /api/auth/logout | Revoke the current browser session |
| GET /api/auth/tokens | List active personal token metadata for this browser account |
| POST /api/auth/tokens | Send `{"label":"My laptop"}` and receive the new token and its metadata once |
| DELETE /api/auth/tokens | Send `{"id":"<token UUID>"}` to revoke one personal token |
| POST /api/eval/token | Create a new evaluation user and return a one-hour bearer token |

### Demo logins

These two accounts use fictional details and intentionally public passwords.
Anyone with a demo login can see that account's changes and revoke its
personal tokens. Use a separate registration for private testing. Never
enter real details or reuse either password elsewhere.

| Name | Email | Public demo password | Initial preferences |
| --- | --- | --- | --- |
| Aarav | `aarav@twiggy.test` | `Demo-Masala-300` | Bengaluru, vegetarian, exclude peanut, ₹300 |
| Meera | `meera@twiggy.test` | `Demo-Millet-500` | Pune, Jain, exclude dairy, ₹500 |

Run the following after applying both schema migrations. It reads the
connection settings and prints the endpoint ID and database without
connecting to the database.

```sh
npm run db:seed:demo
```

Check the target against the Neon branch you intend to use. Run the
command printed by the preview only when it matches. The form is
`npm run db:seed:demo -- --target=ep-example/neondb`. The argument contains
the endpoint ID and database name only. Do not paste a connection string.
A first run creates two accounts. A repeat run reports zero created and
preserves existing passwords, profile edits and sessions. A conflicting
identity stops the whole transaction. Signup reserves both demo emails.
There is no automatic demo seed during install, build or server startup.

Sign in to each account in a separate browser profile. Check that the
cities and filters differ. Changes in one account should leave the other
unchanged. Existing users can sign in with their current password. Their
first successful password login upgrades the stored scrypt hash. There
is no password reset, new database migration or catalogue reload for this step.

### Personal tokens

Open **Profile → Manage API tokens**. Name the client and select
**Generate token**. Copy it into the trusted client's private bearer
credential setting before selecting **Done**. Closing the panel discards
the displayed secret. If you lose it, revoke it and generate another.
Choose a descriptive label without secrets. Each token lasts 30 days
unless revoked. Signing out ends the current browser session only.
The active list contains labels, IDs and dates. Creating and revoking
tokens requires a signed-in browser and a matching Origin.

Use `Authorization: Bearer <token>` for `POST /api/search`. Both personal
and evaluation tokens apply their owner's current profile. The remote
`/mcp` endpoint is still pending.

To check session expiry, open the signed-in site in two tabs. Sign out
in the second tab, then press **Search dishes** in the first. Expect a
sign-in prompt and no results. Signing back in restores profile search.
A fresh guest page can still search.

### Evaluation tokens

For an isolated evaluator identity, run this PowerShell example against
a running development server. It creates one database user and saves the
token only in the current shell variable. Keep it out of logs and screenshots.

```powershell
$base = 'http://localhost:3000'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
$result = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile
$headers = @{ Authorization = "Bearer $($result.token)" }
$search = '{"city":"Pune","diet":"nonveg","allergens":[],"budgetRupees":700,"minSpice":0,"maxMinutes":90}'
$matches = Invoke-RestMethod -Method Post -Uri "$base/api/search" -Headers $headers -ContentType 'application/json' -Body $search
$matches.results | Select-Object -First 3 dish, kind, totalPaise
```

The response from `POST /api/eval/token` is exactly `{"token":"..."}`. Search
checks the saved profile even when the request asks for broader results.
In this example the returned dishes must be vegetarian, exclude declared
peanuts and cost at most 50,000 paise. A wrong or expired bearer returns
HTTP 401. The remote MCP transport is still pending.

`npm test` includes authentication, validation and isolation checks with
an in-memory store. `npm run test:data` checks all six cities against the
official files. Before a public launch, test origin handling on the deployed
host and add distributed request limits and expired evaluation-user cleanup.
Current throttling is per server process. Expiry prevents use of old tokens
but does not delete rows.

## Search API

Send JSON to `POST /api/search`. This example uses the default filters.

```json
{
  "city": "Bengaluru",
  "diet": "veg",
  "allergens": ["peanut"],
  "budgetRupees": "300.00",
  "budgetMode": "under",
  "minSpice": 4,
  "maxMinutes": 30
}
```

Choose Bengaluru, Chennai, Delhi, Hyderabad, Mumbai or Pune. ETA uses a
fixed point in each city, without street-level geocoding. Optional
`cuisine` filters restaurant cuisine and `minRating` sets the minimum
restaurant rating (0 to 5). Signed-in searches use the saved city.
`dishName` and `quantity` are optional. Quantity defaults to 1. Choose
`veg`, `jain`, `eggetarian` or `nonveg` for diet. Send an empty allergen array
when there are no restrictions. Budgets accept a decimal string or number
with at most two decimal places. The default `under` excludes the exact
amount. Use `upTo` to include it.

Successful requests return HTTP 200 with a `results` array. Each match includes
official dish and restaurant IDs, names, food kind, total in paise, ETA in
minutes and spice level. No matches gives `{"results":[]}`. Errors include
`error.code` and `error.message`. Malformed filters return HTTP 400 before database access. A saved city
mismatch returns HTTP 400 after authentication. Missing configuration, database failures and invalid menu
records return HTTP 503. Unexpected search errors return HTTP 500.

### PostgreSQL search verification (Phase 1B.4)

With the app running locally against seeded development Neon, run
`npm run db:search` in another terminal. For a different local port use
`npm run db:search -- 3001`. It compares the complete ordered HTTP response
with the same handler using the local menu files. The 11 cases include the
30- and 25-minute demos, diet, aliases, budget boundaries and quantity.
This check needs live access through the app. Both ordinary test suites
remain offline.

The [repository](src/lib/search-catalogue.ts) reads open restaurants in
the requested city and their menus. The existing commerce functions compute
eligibility, price and ETA. Results sort by ETA, total paise and official
dish ID. Search uses demo coordinates per city and has no JSON fallback.

## Try the local example

The terminal examples use Node's built-in TypeScript support. They need
no API keys or database.

```sh
npm test
npm run demo
```

The example uses synthetic records. A vegetarian customer with a peanut allergy
and a ₹500 default budget asks for lunch under ₹300 within 30 minutes.

| Proposed cart | Result |
| --- | --- |
| One ₹240 paneer wrap | 18 min in the kitchen plus 9 min on the road. Ready for preview. |
| Two wraps | ₹480 exceeds the lunch limit. |
| Wrap with groundnut chutney | Rejected because groundnut matches peanut. |
| Egg wrap | Rejected because the profile is vegetarian. |

Try changing the distance from 3 to 5 km in `examples/lunch.ts` and rerun
the demo. The first wrap now misses the delivery window by three minutes.

## Search the v1 catalogue

With the local files in place, run the catalogue checks and terminal demo.

```sh
npm run test:data
npm run demo:data
```

The demo translates sample request 1 into filters by hand. At the example
Bengaluru coordinates, four dishes meet the 30-minute limit. The fastest is
D2114 at R085 for ₹272 in 20 minutes. The catalogue tests also check a
25-minute limit, which leaves only D2114. This is a catalogue search. It
does not run an AI agent, change a cart or place an order.

## Commerce validation

- The importer accepts the seven official allergen tags. Profiles can also
  use aliases such as `soya` for `soy` and `groundnut` for `peanut`. Matching
  ignores case and extra whitespace.
- An empty list means no allergens are declared. Missing or blank data
  produces `MISSING_ALLERGEN_DATA`. Unsupported or ambiguous labels such as
  `nuts` produce `UNSUPPORTED_ALLERGEN` and need clarification.
- `findDishes` checks the city, coordinates, filters, profile budget and
  allergen list before scanning the catalogue. Invalid inputs raise a
  `RangeError` identifying the field. A valid search with no matches returns
  `[]`. Spice levels are integers from 0 to 5. Ratings can include decimals.
- Prices and quantities must be positive integers. Budgets in paise and
  time limits in minutes can be zero. A ₹300 dish exceeds a strict limit
  of 29,999 paise and fits an inclusive limit of 30,000 paise.

## Implementation status

- Working locally — Next.js search page and `POST /api/search` for the
  six cities, diet and allergen checks, validated single-restaurant
  cart quotes, budget and ETA checks, the number of confirmations required,
  and PostgreSQL-backed search over open menus.
- Database foundation — Prisma 7 client generation and read-only connectivity
  checks for pooled and direct Neon endpoints.
- Development Neon — ten commerce tables, a repeatable v1 catalogue import
  and read-only verification against the original files.
- Implemented — registration, sign-in, profile edits, sign-out, personal tokens and evaluation tokens.
- Pending — remaining commerce endpoints, MCP tools, chat, confirmation enforcement,
  tracking, deployment and evaluation against the supplied intents.

The two demo accounts require an explicit seed on each target database.
Public deployment and end-to-end agent scores are pending. See [the design](ARCHITECTURE.md) for assumptions.
Keep local credentials in `.env` and raw data under `data/raw/`.

## AI usage log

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
