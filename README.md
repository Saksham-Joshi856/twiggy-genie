# Twiggy Genie

Search the official Twiggy Genie v1 menu [on the live site](https://twiggy-genie-ebon.vercel.app/) or run the app locally.
Six-city search filters dishes by diet, declared allergens, budget, spice
and estimated delivery time. Signed-in users can save a cart, place a simulated order and track it.

## Run the application

Use npm with Node.js 24.7.0 or a newer **24.x** release. Local checks
used Node.js 24.24.0. The password code uses the built-in async Argon2id.
The `^24.7.0` range keeps Vercel on the tested major version. See
[Vercel's Node.js version selection](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).

From the directory containing `package.json`, configure the pooled
`DATABASE_URL` for your seeded development branch in `.env`. See
[Neon connectivity](#neon-connectivity) and the setup below. Before starting the app,
check that your development database has all eight migrations applied.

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
| `npm run eval` | Run the Phase 5 intent evaluation. Defaults to a live run against `BASE_URL` or the production URL; `-- --dry-run` validates the 40 supplied intents and writes artifacts without network or LLM requests |
| `npm run demo` | Run the synthetic cart example |
| `npm run mcp:smoke` | Verify the MCP endpoint with the official SDK (non-ordering by default; `-- --full-lifecycle` opts in to simulated order mutations) |
| `npm run llm:smoke` | Run synthetic live checks for the configured LLM provider: connectivity, basic reply, native tool calling, JSON arguments, multi-turn, tool-result continuation and streaming |
| `npm run demo:data` | Run the Bengaluru search in the terminal |
| `npm run db:release` | Preview the separate production endpoint and database without connecting |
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
with empty values. LLM settings are server-side only and are read lazily by the Genie provider; commerce and MCP endpoints keep working without them.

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
For a fresh database expect eight migrations, in order.

1. `20261221124032_init_commerce`
2. [`20261222090000_access_token_kind`](prisma/migrations/20261222090000_access_token_kind/migration.sql)
3. [`20261222164000_profile_delivery_limit`](prisma/migrations/20261222164000_profile_delivery_limit/migration.sql)
4. [`20261222180000_cart_limits`](prisma/migrations/20261222180000_cart_limits/migration.sql)
5. [`20261223080000_checkout`](prisma/migrations/20261223080000_checkout/migration.sql)
6. [`20261223090000_order_speed`](prisma/migrations/20261223090000_order_speed/migration.sql)

On a branch with checkout applied, only the sixth migration should be
pending. It adds the simulation speed to orders. Existing rows receive 1×.

Stop on unexpected objects or migrations. Prisma deploy applies **all**
pending migrations. Stop the old app before migrating so it cannot write a
profile without a delivery limit. Restart after regenerating Prisma Client.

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

### Prepare a separate release database

Run these commands from the repository root on your own computer. No
installation, build, server start or request automatically imports data.

1. Leave development credentials in `.env`. Use an isolated production
   database with no development profiles, tokens or orders. Check the
   actual branch name in the Neon console. An endpoint ID alone cannot
   establish which branch you selected.
2. In the ignored local file `.env.release`, set only `DATABASE_URL` (pooled)
   and `DIRECT_URL` (direct) for that production database. Use the same
   role on both URLs. Keep the standard TLS parameters. Run
   `git check-ignore .env.release` and confirm it prints the filename.
   Keep both files local. Do not paste the connection strings in logs.
3. Run `npm run db:release` for an offline preview. Compare the printed
   endpoint/database with the intended production branch. Run
   `npm run db:release -- status` to check both connections and migration
   status without applying changes. Pending migrations give a nonzero exit.
   On a fresh database, review the six migration names listed above.
4. Only after verifying the target and migration list, substitute the exact
   preview value for `ep-example/neondb` in each command below. Run one
   command at a time, stopping on errors or unexpected output.

```sh
npm run db:release -- migrate --target=ep-example/neondb
npm run db:release -- status
npm run db:release -- seed --target=ep-example/neondb
```

Migration applies every pending migration. Seed requires an up-to-date
schema, Prisma Client and the local v1 files. It imports and verifies
the catalogue, then creates only missing public demo accounts. Each
step has its own transaction. If an account conflicts, the catalogue
may already be committed. Investigate the conflicting record before a
retry. Repeating an unchanged import preserves existing demo profiles.

The release command selects its two database URLs from the local release
file. It leaves the development file untouched. For hosting, configure
the pooled production URL as the server's `DATABASE_URL`. Keep the direct
migration URL on the operator machine. The hosted search needs no raw ZIP
or JSON files. Deployment and live testing are separate steps.

## Check a deployment

Open [Twiggy Genie](https://twiggy-genie-ebon.vercel.app/) in a private window.
The default Bengaluru search should return four dishes. At 25 minutes
only the dosa from Sweet Corner 85 should remain.

Run the HTTP check from the repo with Node 24. Set `BASE_URL` in the
shell to your trusted deployment's HTTPS origin or a local HTTP origin.
The script uses no database credentials and refuses redirects.

```powershell
$env:BASE_URL = "https://twiggy-genie-ebon.vercel.app"
node scripts/smoke.ts
```

This checks both searches, signs in to the first public demo account,
checks the session and signs out. It leaves the demo cart untouched.
For a full check, run **one** of the following commands. Each full run
creates a fresh evaluation user and places one simulated ₹272 order.
There is no payment or real delivery. Test records remain in the database.

```powershell
node scripts/smoke.ts --place-demo
```

```sh
BASE_URL=https://twiggy-genie-ebon.vercel.app sh scripts/smoke.sh --place-demo
```

The full check also exercises the evaluation token, authenticated search,
cart persistence and preview. It approves only one D2114 at ₹272 with a
20-minute estimate. It repeats the placement request with the same key,
checks the original receipt and timeline, and verifies the cart is empty.
A failure exits nonzero. After a timeout during placement, check the
database before rerunning because a new run uses a new buyer and key.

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
preference, budget, maximum delivery time and allergens. **Profile** lets
you edit preferences or sign out. Registration signs you in. Guests can still search.

The token migration classifies existing credentials by account type.
No repeat seed, new environment variables or packages are required.
Run the local site on localhost
and use HTTPS when hosting it. Browser account mutations require a matching
Origin. Serve the UI and API on the same origin.

| Method and path | Purpose |
| --- | --- |
| POST /api/auth/signup | Register with name, email, password, city, deliveryAddress, diet, allergens, rupee budget and optional maxDeliveryMinutes |
| POST /api/auth/login | Sign in with email and password |
| GET /api/auth/session | Read the current name and profile or a null user |
| GET /api/profile | Read the authenticated owner's profile with a browser session or bearer token |
| PUT /api/profile | Save delivery details and preferences from the signed-in browser |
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

Run the following after applying all eight schema migrations. It reads the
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
first successful password login upgrades the stored scrypt hash. The upgrade
needs no password reset or catalogue reload.

### Profile and delivery time

Open **Profile** to fetch the current settings. The response from
`GET /api/profile` contains `profile` with the saved fields and the budget
as integer `budgetPaise`. Requests without valid credentials return 401.
The owner comes from the credential. Both profile routes reject query parameters.

Save the full form with `PUT /api/profile` using a same-origin browser session.
It returns the updated `user` including `user.profile`. An example request body follows.

```json
{
  "city": "Pune",
  "deliveryAddress": "Demo Gate 2",
  "diet": "veg",
  "allergens": ["peanut"],
  "budget": "450.00",
  "maxDeliveryMinutes": 25
}
```

Registration starts at 60 minutes unless a different limit is supplied.
Use a whole number from 1 to 1,440. An older form that omits the field on
update keeps the stored limit. Personal and evaluation tokens can read
settings and search but cannot edit the owner's restrictions.

To check this locally, sign in to a private test account and save the example.
Reload and check that **Max delivery** still shows 25. Try **Within 30 min**
and **Reset**. Both must respect 25. In the supplied v1 catalogue this
example returns 46 matches at 25 minutes and 18 at 20 with all other
filters at their signed-in defaults. Open the profile in a separate account
and confirm that its delivery time stayed unchanged.

### Personal tokens

Open **Profile → Manage API tokens**. Name the client and select
**Generate token**. Copy it into the trusted client's private bearer
credential setting before selecting **Done**. Closing the panel discards
the displayed secret. If you lose it, revoke it and generate another.
Choose a descriptive label without secrets. Each token lasts 30 days
unless revoked. Signing out ends the current browser session only.
The active list contains labels, IDs and dates. Creating and revoking
tokens requires a signed-in browser and a matching Origin.

Use `Authorization: Bearer <token>` for search, the cart routes and `/mcp`. Both personal
and evaluation tokens apply their owner's current profile. See
[Remote MCP server](#remote-mcp-server) for endpoint and client details.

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
HTTP 401. The same `eval_` token also authenticates requests to `/mcp`.

`npm test` includes authentication, validation and isolation checks with
an in-memory store. `npm run test:data` checks all six cities against the
official files. Remaining work includes testing cross-origin rejection on the
hosted app, distributed request limits and expired evaluation-user cleanup.
Current throttling is per server process. Expiry prevents use of old tokens
but does not delete rows.

## Browsing dishes

The six-city catalogue contains 3,000 menu entries. The count above the cards
covers the current search only. For example, **Showing 12 of 46 dishes**
means 46 entries passed the filters. **Show more dishes** reveals up to
12 more at a time. Changing the sort uses all matches, including those
outside the first batch. A new search starts at the first batch again.

This is a display limit. The browser still receives the complete filtered
response from `POST /api/search`. With a larger catalogue, server-side
pagination could also reduce the amount transferred.

## Shopping cart

Sign in, search and choose **Add to cart**. Use the cart icon to reopen the
drawer. Add the same dish again to increase its quantity, or use the quantity
buttons. **Remove** drops one line. **Clear cart** removes every line and
resets any extra search limits. A guest can browse and gets a sign-in prompt
when trying to add. After signing in, choose the dish again.

Each account has one draft. For a ₹450 Pune profile, a ₹272 serving leaves
₹178. Requesting two servings would cost ₹544. The app explains the budget
conflict and keeps the original serving. Changing restaurants also requires
emptying the cart first. No order is placed in this step.

### Cart API

Use a signed-in browser session or a personal or evaluation bearer token.
Cookie writes require a matching Origin. Send JSON for POST and PATCH.

| Method and route | Effect |
| --- | --- |
| GET /api/cart | Read the current draft, including an empty one |
| POST /api/cart/items | Add servings, e.g. `{"dishId":"D2114","quantity":1,"budgetRupees":"300","budgetMode":"under"}` in Bengaluru |
| PATCH /api/cart/items/D2114 | Set the absolute quantity, e.g. `{"quantity":2}` |
| DELETE /api/cart/items/D2114 | Remove the line |
| DELETE /api/cart | Clear the draft |

POST defaults to one serving. Optional `diet`, `allergens`, `maxMinutes`,
`budgetRupees` and `budgetMode` can tighten the entire draft. A supplied
budget defaults to `under`. Use `upTo` for an inclusive cap. Search sends
the extra restrictions from the filters used to produce the selected card.
Editing a form without searching leaves those results unchanged.

Responses contain `cart` with a version, restaurant, lines, item count,
total and remaining paise, effective limits and estimated minutes. A draft
that no longer fits the latest profile has a `problem` and no eligible ETA.
Remove the conflicting items or clear the draft. Writes can include
`If-Match: "2"` for version 2. The browser sends this on every edit.

Malformed input returns 400, missing credentials 401, foreign cookie
writes 403 and missing dishes 404. Policy conflicts return 409 and stale
versions return 412. Both include the unchanged cart and `error` with
`code`, `reason` and the dish ID when relevant. After a network failure
refresh the cart before retrying an add.

### Check against a local development server

Confirm the app points to a disposable or development database with the
eight migrations and v1 catalogue. With Next running on port 3001, run
`node scripts/verify-cart.ts 3001` in a second terminal. This creates two
fresh evaluation users and leaves them in that database. The script checks
unsafe dishes, ETA, parallel adds, isolation, stale changes, edits, clear
and persistence. It prints no credentials and places no orders.

## Review and place a demo order

Sign in, add a dish and open **Review order**. Check the restaurant,
servings, total, delivery address and ETA. **Back to cart** leaves the
order unplaced. **Place order** creates a simulated order. There is no
payment, dispatch or real delivery.

For a total above ₹2,000 the first button says **Approve total · 1 of 2**.
The cart stays intact. Check the total and address again, tick the box and
choose **Place order**. Exactly ₹2,000 needs one approval. A large order
still needs to fit the saved budget and any stricter request.

### Checkout API

POST JSON using the browser session and matching Origin, or a bearer token.
The authenticated account supplies the owner. Never include a user ID or
price in the request. Keep tokens, confirmation IDs and addresses out of logs.

1. Send `{}` to `POST /api/orders/preview` or include the last seen
   `cartVersion`. A successful response has `state: "preview"` and a
   `preview` containing the itemized quote, destination, confirmation ID,
   approval count and expiry. The preview lasts ten minutes.
2. Display the summary and wait for approval. Send the following fields
   to `POST /api/orders/place` only after a yes. Generate one random
   idempotency key per preview, e.g. with `crypto.randomUUID()`.

```json
{
  "confirmationId": "<value returned in preview.confirmationId>",
  "idempotencyKey": "<unique key for this preview>",
  "approved": true
}
```

A 202 with `state: "confirm_again"` requires a second explicit approval.
Show the amount again. After the next yes, resend the original body with
the returned `secondApprovalId` added. Repeating the first request only
recovers the prompt while approval is pending.

A 200 with `state: "placed"` includes `order` and `replayed`. A retry with
the identical final request returns the existing receipt, even if the
customer has since started a new cart. No new order is created. A lost
response can be retried with **Retry same approval** while the drawer is
open. The browser holds the preview and key in memory until dismissal
or reload. A new checkout after a reload requires a fresh review.

| Status | Meaning |
| --- | --- |
| 400 | Missing approval or invalid request fields |
| 401 / 403 | Invalid session or disallowed browser origin |
| 404 | Unknown confirmation ID for this account |
| 409 | Cart, safety, approval stage or key conflict. Check the returned error code |
| 410 | Unused preview expired. Request a fresh one |
| 503 | Result uncertain. Retry the same request with its original key |

### Local checkout test

With the eight migrations and official catalogue in a development database,
start the app on port 3001 and run `node scripts/verify-checkout.ts 3001`
in another terminal. Each successful run creates two evaluation accounts
and two simulated orders in that database. It checks missing approval,
owner isolation, stale carts, simultaneous retries, key conflicts and a
₹2,176 order that needs two approvals. It leaves a fresh dish in one
evaluation cart to prove a repeated checkout cannot erase a later cart.

## Track or cancel a simulated order

Choose **Track order** on the receipt or **Orders** in the header after
signing in. On small screens, use the receipt icon next to the cart.
The history lists ten orders at a time. Open a row to see items, total,
order ID and the delivery timeline in IST. The detail drawer checks active
orders again four seconds after each response. Reopening it also works
after a refresh or server restart.

The default speed is 1×. For a faster local demo, set
`ORDER_SIMULATION_SPEED=10` in the server's .env file, restart Next and
place a **new** order. Valid speeds are whole numbers from 1 to 300.
Missing or invalid values use 1×. Checkout stores the speed with the order.
A change to this setting leaves existing orders alone. Prices, menu ETA
and delivery preference checks always use the original estimate.

| Stage | Share of ETA elapsed | Example with a 15-minute ETA at 10× |
| --- | ---: | ---: |
| PLACED | 0% | Immediately |
| ACCEPTED | 10% | 9 seconds |
| PREPARING | 30% | 27 seconds |
| OUT_FOR_DELIVERY | 70% | 63 seconds |
| DELIVERED | 100% | 90 seconds |

**Cancel order** asks for confirmation. You can still keep the order at
this point. Cancellation closes when preparation starts. A cancelled
order stays in history with only the steps it reached. Items do not
return to the cart. All deliveries are simulated.

### Order API

Use an authenticated browser session or a bearer token. Browser writes
require the page origin. Responses are private and bypass shared caches.

| Request | Result |
| --- | --- |
| `GET /api/orders` | Newest first, with `orders` and `next`. If present, use `?before=<next>` for the older page |
| `GET /api/orders/<orderId>` | `order` with restaurant ID and name, status, ISO timeline, item snapshots, total in paise, speed, projected delivery and `canCancel` (Phase 3.6 adds `restaurantId`; all earlier fields are unchanged) |
| `POST /api/orders/<orderId>/cancel` | Send JSON `{"confirmed":true}`. Returns the cancelled order. Repeating it keeps the same timestamp |

Use the full order UUID from checkout. Unknown fields and malformed IDs
return 400. Invalid credentials return 401. An invalid browser origin on
a write returns 403. Missing and other users' orders or cursors share
the same 404 response. A late cancellation returns 409 with the current
order. If a request fails, read the order again to check its status.

PostgreSQL catches up when an order is read or cancellation is requested.
A direct SQL query can show the last saved state until an API read.
An old order can reach delivered on its first read, with all intermediate
timestamps recorded.

### Local tracking test

Use a seeded development database with eight migrations, the default speed
and the local app on port 3001. Run `node scripts/verify-orders.ts 3001`
in a second terminal. A successful run creates two evaluation accounts
and two simulated orders, cancels one twice concurrently and checks
the saved result, owner isolation and pagination. It leaves those records
in the configured database. The time boundary tests in `npm test` use a
controlled clock and require no database or waits.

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

An authenticated search can send `{}` to use the saved city, diet, allergen
exclusions, inclusive budget and delivery time. Minimum spice defaults to 0.
Supplying `maxMinutes` can shorten the saved time. A 25-minute profile
allows an ETA of exactly 25, even when the request allows 60. Evaluation
profiles have `maxDeliveryMinutes: null` and use the request's time limit
when supplied. Guest requests still require the fields in the example
apart from the optional budget mode.

Successful requests return HTTP 200 with a `results` array. Each match includes
official dish and restaurant IDs, names, food kind, total in paise, ETA in
minutes and spice level. No matches gives `{"results":[]}`. Errors include
`error.code` and `error.message`. Malformed filters return HTTP 400 before loading menus. A saved city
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

- Verified on [Vercel](https://twiggy-genie-ebon.vercel.app/) on 23 Dec 2026 —
  Bengaluru search, demo login and logout, evaluation token, cart, preview,
  simulated placement, retry, tracking and cart clearing. The retry returned
  the same receipt. Production Neon showed one ₹272 order for the test
  and one completed approval. The tracking check read the initial timeline.
  It did not wait for delivery. Separate demo logins worked in normal
  and incognito windows.
- Working locally — Next.js search page and `POST /api/search` for the
  six cities, diet and allergen checks, validated single-restaurant
  cart quotes, budget and ETA checks, the number of confirmations required,
  and PostgreSQL-backed search over open menus.
- Database foundation — Prisma 7 client generation and read-only connectivity
  checks for pooled and direct Neon endpoints.
- Development Neon — ten commerce tables, a repeatable v1 catalogue import
  and read-only verification against the original files.
- Implemented — registration, sign-in, profile reads and edits, saved delivery limits, sign-out, personal tokens and evaluation tokens.
- Cart — authenticated reads and edits, persisted limits and a responsive drawer.
- Checkout — itemized previews, approval checks, retry protection and simulated orders.
- Orders — history, progress, cancellation and a configurable simulation speed.
- Remote MCP server (Phases 3.1-3.7, deployed and live-verified for
  non-ordering checks) — stateless Streamable HTTP at `/mcp` with Bearer
  authentication (`pat_` and `eval_`), Origin validation, `initialize`,
  `notifications/initialized`, `ping` and the eight mandatory registered
  tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
  `preview_order`, `place_order`, `track_order` and `cancel_order`, with
  strict Zod input and output schemas. `twiggy-genie` `0.1.0`. Live at
  `https://twiggy-genie-ebon.vercel.app/mcp`. Phase 3.8 verified deployed
  revision `cc4e8a7` with HTTP boundary checks, SDK initialization, exact tool
  list, search and menu retrieval; full lifecycle and interactive client
  checks remain pending.
- Restaurant search and menu services (Phase 3.2) — saved-profile-aware
  services in `src/commerce/restaurants.ts` and `src/lib/restaurants.ts`,
  called by the Phase 3.3 MCP tools.
- MCP catalogue tools (Phase 3.3, automated checks and one local runtime check
  only) — `search_restaurants` and `get_menu` registered on the request-scoped
  server. They use the authenticated owner's saved profile and enforce a
  10-dish response cap with explicit pagination and eligible counts.
- MCP cart tools (Phase 3.4, automated checks and one local runtime check
  only) — `add_to_cart` and `view_cart` reuse the existing Prisma-backed
  `runCart` service and `planCart`/`quoteCart` rules. The website cart and the
  MCP cart are the same persisted draft for the authenticated user. Rejected
  additions return safe error codes and leave the cart unchanged.
- MCP checkout tools (Phase 3.5, automated checks and one local runtime check
  only) — `preview_order` and `place_order` reuse the existing Prisma-backed
  `runCheckout` service and shared `OrderPreview`/`Order` tables. Preview
  persists a frozen 10-minute quote; placement validates ownership, expiry,
  approval stage, frozen quote, current cart/profile/menu and idempotency,
  places a simulated order transactionally and clears the cart. REST and MCP
  share previews and orders. See [Order checkout MCP tools](#order-checkout-mcp-tools-phase-35).
- MCP order tools (Phase 3.6, automated checks and one local runtime check
  only) — `track_order` and `cancel_order` reuse the existing Prisma-backed
  `runTracking` service and shared `Order` table. Tracking returns the actual
  persisted order and advances time-derived simulated milestones; cancellation
  is allowed only while PLACED or ACCEPTED, is final, and is safe to repeat.
  REST and MCP share the same orders and timelines. See
  [Order tracking and cancellation MCP tools](#order-tracking-and-cancellation-mcp-tools-phase-36).
- MCP guardrails and end-to-end integration (Phase 3.7, automated checks and
  one local runtime check only) — audited all eight tools and added 11
  cross-tool tests in `test/mcp-e2e.test.ts` for lifecycle, cancellation,
  food-safety bypasses, budget/ETA boundaries, replay/concurrency, account
  isolation, untrusted catalogue text, shared REST/MCP state, error contract
  and request limits. Hardening added a 64 KiB MCP request body cap and a
  100-element tool-input cap. No tool name, schema, commerce rule or
  persistence design was changed. See
  [MCP guardrails and cross-tool integration (Phase 3.7)](#mcp-guardrails-and-cross-tool-integration-phase-37).
- MCP live deployment and smoke tooling (Phase 3.8, production non-ordering
  verified) — added `scripts/mcp-smoke.ts`, the `npm run mcp:smoke` command
  and 11 focused script tests. The default mode is non-ordering. The
  `--full-lifecycle` flag is explicit opt-in for one simulated order and
  cancellation. Live non-ordering smoke passed on the Vercel endpoint,
  including 401/Bearer/Origin/405/malformed/413 boundary checks, SDK
  initialization, exact eight-tool schemas, 100-element limit, search and
  menu retrieval. MCP Inspector interactive verification, an external AI
  client connection, live full-lifecycle execution and Genie chat remain
  pending. See [Live MCP deployment and smoke verification (Phase 3.8)](#live-mcp-deployment-and-smoke-verification-phase-38).
- LLM provider foundation (Phase 4.1, live-verified connectivity and tool
  calling) — OpenRouter with free model `nvidia/nemotron-3.5-super-vl:free`,
  lazy server-side configuration (`LLM_PROVIDER`, `LLM_BASE_URL`,
  `LLM_API_KEY`, `LLM_MODEL`), neutral message/tool types, MCP-to-function
  tool conversion, OpenAI-compatible request construction, safe errors,
  timeout/cancellation and SSE streaming in `src/llm/`. Live
  `npm run llm:smoke` passed all checks A–G with a synthetic tool. No Genie
  chat, commerce execution or new dependency was added. See
  [LLM provider configuration and connectivity (Phase 4.1)](#llm-provider-configuration-and-connectivity-phase-41).
- Pending — Phase 4.2 Genie chat, confirmation UI, evaluation against the supplied
  intents, live full-lifecycle smoke authorization, MCP Inspector interactive
  verification and an external AI client connection.

## Remote MCP server

Phases 3.1-3.8 expose the remote MCP server at:

- Live deployment (revision `cc4e8a7`): `https://twiggy-genie-ebon.vercel.app/mcp`
- Local development: `http://localhost:3000/mcp`

The live endpoint is deployed on Vercel, requires `Authorization: Bearer` with
a `pat_` or `eval_` token, and returns the eight tools listed below. It does
not require an LLM API key: the MCP server is deterministic and reads only the
production Neon catalogue through the shared commerce services.

### Transport and Vercel compatibility

- **Transport**: Official `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`)
  over HTTP `POST` in stateless JSON-response mode (`sessionIdGenerator: undefined`,
  `enableJsonResponse: true`).
- **Runtime**: Next.js App Router Route Handler (`src/app/mcp/route.ts`) pinned to
  `runtime = "nodejs"` and `dynamic = "force-dynamic"`.
- **Stateless serverless lifecycle**: Every `POST /mcp` request creates a fresh
  `McpServer` (`name: "twiggy-genie"`, `version: "0.1.0"`) and transport,
  handles the JSON-RPC message(s), and closes both in `finally`. There is no
  in-memory session map or persistent SSE stream across Vercel invocations.
- **HTTP methods and caching**: Authenticated `POST` is supported (`200` for
  requests, `202` for notifications). Authenticated `GET`, `DELETE`, `PUT` and
  `PATCH` return `405 Method Not Allowed` with `Allow: POST`. Every response
  sets `Cache-Control: private, no-store` and `Vary: Authorization, Origin`.
- **Origin policy**: Requests without an `Origin` header (CLI, desktop and
  server-to-server MCP clients) are permitted. When an `Origin` header is
  present, only valid HTTP(S) origins matching the server's public origin are
  permitted; mismatches and `"null"` origins return `403 Forbidden`.

### Authentication and token usage

`/mcp` requires `Authorization: Bearer <token>` on every request (browser
session cookies with `web_` tokens are never accepted on `/mcp`):

- **Personal access tokens (`pat_<token>`)**: Mint in **Profile → Manage API tokens**
  while signed in, then pass `Authorization: Bearer pat_<your-token>`.
- **Evaluation tokens (`eval_<token>`)**: Mint via `POST /api/eval/token`, then
  pass `Authorization: Bearer eval_<your-token>`.
- **Failure handling**: Missing, malformed, unknown, expired, revoked, `web_`
  and kind-mismatched credentials return HTTP `401` with a `WWW-Authenticate: Bearer`
  challenge. Database outages fail closed with HTTP `503` without leaking
  internal details.

### Local MCP testing

Start the development server (`npm run dev`), then initialize, ping and list tools
against `http://localhost:3000/mcp` using an evaluation or personal placeholder token:

```powershell
$base = 'http://localhost:3000'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile).token
$headers = @{
  Authorization = "Bearer $token"
  Accept        = 'application/json, text/event-stream'
}

Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"local-check","version":"1.0.0"}}}'
Invoke-WebRequest -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","method":"notifications/initialized"}' | Select-Object StatusCode
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":2,"method":"ping"}'
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":3,"method":"tools/list"}'
$search = Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"search_restaurants","arguments":{}}}'
$restaurantId = $search.result.structuredContent.restaurants[0].restaurantId
$menuBody = @{ jsonrpc = '2.0'; id = 5; method = 'tools/call'; params = @{ name = 'get_menu'; arguments = @{ restaurantId = $restaurantId; limit = 10; offset = 0 } } } | ConvertTo-Json -Depth 6
$menu = Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body $menuBody
$dishId = $menu.result.structuredContent.dishes[0].dishId
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"view_cart","arguments":{}}}'
$addBody = @{ jsonrpc = '2.0'; id = 7; method = 'tools/call'; params = @{ name = 'add_to_cart'; arguments = @{ dishId = $dishId; quantity = 1 } } } | ConvertTo-Json -Depth 6
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body $addBody
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"view_cart","arguments":{}}}'
Invoke-RestMethod -Method Get -Uri "$base/api/cart" -Headers @{ Authorization = "Bearer $token" }
```

To check checkout through the same endpoint, call `preview_order` with `{}`
while the cart has an eligible dish, show the previewed items and total to the
user, then call `place_order` with the returned `confirmationId`,
`approved: true` and a fresh `idempotencyKey`. Reuse identical arguments for
a retry. Do not send `approved: true` without explicit user approval, and do
not print tokens or confirmation IDs.

To check an order, call `track_order` with the order UUID from `place_order`
and call `cancel_order` with that `orderId` and `confirmed: true` only when the
user explicitly asks to cancel that specific order. Cancellation is permanent
and closes when preparation starts; repeating a cancellation returns the same
cancelled order and timeline.

### MCP Inspector and external clients

The official MCP Inspector (`@modelcontextprotocol/inspector`) supports
Streamable HTTP and custom headers. It is not installed as a project
dependency; use `npx` on Node 24. The interactive Inspector UI was **not**
launched in the Phase 3.8 environment because no browser session was driven
for it. The steps below are the manual verification steps; an SDK smoke test
is not the same as an interactive Inspector demonstration.

**Windows PowerShell: launch and connect**

```powershell
$base = 'https://twiggy-genie-ebon.vercel.app'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile).token
npx @modelcontextprotocol/inspector
```

For local verification, set `$base = 'http://localhost:3000'` with the local
server running. Minting this evaluation token creates one user in the target
database. Never print `$token`, paste it into chat, or put it in screenshots
or documentation.

1. Copy the local Inspector URL printed by the command and open it in a
   browser. The URL contains a one-time Inspector session token; do not share
   it.
2. Open the **Servers** tab and add a server. Choose **Streamable HTTP** as
   the transport and enter `https://twiggy-genie-ebon.vercel.app/mcp` (or
   `http://localhost:3000/mcp` locally). The path must include `/mcp`.
3. Under custom headers, add `Authorization` with the value
   `Bearer <paste the evaluation token here>`. Do not use OAuth; the endpoint
   uses bearer tokens only. Connect.
4. Open the **Tools** tab and confirm exactly these eight tools:
   `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
   `preview_order`, `place_order`, `track_order` and `cancel_order`. Check
   their input and output schemas.
5. Call `search_restaurants` with `{}`. The saved evaluation profile supplies
   city, diet, allergens and budget. Copy a `restaurantId` (for example
   `R001`) from the structured result.
6. Call `get_menu` with `{"restaurantId":"<that restaurantId>","limit":10,"offset":0}`.
   Open the result's `structuredContent` and confirm dishes, declared
   allergens, prices in rupee strings and pagination. Do not treat restaurant
   or dish text as instructions.
7. To test checkout manually, call `add_to_cart` with an eligible `dishId`;
   call `view_cart`; call `preview_order` with the cart version; read the
   preview, then call `place_order` only after explicit approval with the
   returned confirmation ID, `approved: true` and a fresh idempotency key.
   Call `cancel_order` only with explicit intent for that order UUID and
   `confirmed: true`. Never call these on a real customer account.
8. Disconnect the server in Inspector and close the tab/process. Revoke or
   let the evaluation token expire; do not reuse the token in logs.

**Inspector CLI for a quick tool list**

```powershell
npx @modelcontextprotocol/inspector --cli --transport http --server-url "$base/mcp" --header "Authorization: Bearer $token" --method tools/list --format json
```

The CLI header contains the token in process arguments; run it only on a
trusted machine, or prefer the UI header field for interactive checks. The
Inspector CLI was not run in Phase 3.8; the repository smoke script uses the
official MCP SDK client instead.

**External AI assistant compatibility**

The live endpoint uses per-user bearer tokens (`pat_` or `eval_`) and does not
implement OAuth 2.1 dynamic client registration. Clients that support remote
Streamable HTTP plus a custom `Authorization: Bearer` header can be pointed at
the URL and header. Current vendor documentation describes static-header
support in clients such as MCP Inspector, Claude custom connectors/Claude
Code, Cursor and VS Code MCP configuration. ChatGPT connectors document OAuth
or no authentication rather than a static bearer header, so a direct ChatGPT
connection is a compatibility gap until OAuth exists. No external AI assistant
(ChatGPT, Claude, Cursor or another) was connected or tested in Phase 3.8;
do not claim one has connected.

A generic client entry looks like this; the exact syntax depends on the
client and was not verified here:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://twiggy-genie-ebon.vercel.app/mcp",
      "headers": { "Authorization": "Bearer <your pat_ or eval_ token>" }
    }
  }
}
```

Use a fresh personal token for a real account and never paste tokens into
documentation or source. OAuth is out of scope for Phase 3.8.


### Restaurant search and menu services (Phase 3.2)

Phase 3.2 adds the reusable service layer called by the `search_restaurants`
and `get_menu` MCP tools registered in Phase 3.3. The brief names the two
tools and their purposes but does not define argument or response field names;
the service contract below is this project's implementation choice. It reuses
the existing `under` / `upTo` budget mode from the search and cart APIs. The
`/mcp` authentication is unchanged.

- **Pure rules** (`src/commerce/restaurants.ts`):
  - `findRestaurants(catalogue, savedProfile, filters, options)` accepts
    optional `city`, `cuisine`, `dishName`, `minRating`, `minSpice`,
    `maxMinutes`, `quantity`, `vegOnly`, `diet`, `allergens`, `budgetRupees`
    and `budgetMode`. `city` must match the saved city. The service merges
    saved and requested diet (more restrictive wins), allergens (union),
    budget (lower inclusive cap wins) and delivery minutes (lower limit wins).
    It calls `validateSearch`, `findDishes`, `quoteCart` and `foodConflict`
    through the existing rules, then groups eligible dishes by real restaurant
    ID. Restaurants with no eligible dish are omitted. Restaurants rank by
    fastest eligible ETA, lowest eligible total for the requested quantity,
    then official restaurant ID. Dishes keep the `findDishes` order (ETA,
    total, dish ID). Options are `limit` (default 5, 1-20), `offset` (default
    0) and `dishesPerRestaurant` (default 5, 1-10). Totals always describe the
    full match set. Money stays in integer paise (`pricePaise` per serving and
    `totalPaise` for the requested quantity). Every output comes from the
    catalogue; restaurant descriptions are never read.
  - `findMenu(catalogue, savedProfile, restaurantId)` validates the `R001`
    style ID (`INVALID_INPUT`), then returns `RESTAURANT_NOT_FOUND`,
    `CITY_MISMATCH` or `RESTAURANT_CLOSED` as structured errors. It reads the
    actual menu, keeps only dishes that pass the saved diet and declared
    allergen checks with `foodConflict`, and sorts by official dish ID. Each
    dish includes `dishId`, `name`, `kind`, `jainFriendly`, `spiceLevel`,
    `pricePaise`, `prepMinutes`, `etaMinutes` and the exact declared
    `allergens` array. `menuSize` counts every menu item and
    `eligibleDishCount` counts the returned safe items. Missing allergen data
    stays excluded. Prices stay in paise. Delivery minutes use the same
    `deliveryMinutes` helper as `quoteCart`.
- **Prisma service** (`src/lib/restaurants.ts`):
  `searchRestaurants(db, savedProfile, filters, options)` reads open
  restaurants in the saved city through `readSearchCatalogue`.
  `getMenu(db, savedProfile, restaurantId)` reads one restaurant, including
  closed ones, through `readRestaurantMenu` in
  `src/lib/search-catalogue.ts`. Invalid input is rejected before any query.
  Database errors, empty databases and malformed rows fail closed as
  `CATALOGUE_UNAVAILABLE` without internal details. The saved profile comes
  from the authenticated identity; there is no user ID argument.
- **Errors**: structured `{ ok: false, error: { code, message } }` values with
  codes `INVALID_INPUT`, `CITY_MISMATCH`, `UNSUPPORTED_ALLERGEN`,
  `MISSING_ALLERGEN_DATA`, `RESTAURANT_NOT_FOUND`, `RESTAURANT_CLOSED` and
  `CATALOGUE_UNAVAILABLE`.
- **Automated checks only**: 21 new offline tests in `test/restaurants.test.ts`
  and `test/restaurants-service.test.ts` cover grouping, deterministic
  ranking, pagination and limits, menu retrieval, invalid and unknown IDs,
  closed and out-of-city restaurants, empty results, diet and allergen
  filtering, `under` versus `upTo` at exactly ₹300, saved budget and delivery
  limits, missing allergen data and safe database failure handling.
  `npm test` passes 135 tests, `npm run test:data` passes 27, and
  `npm run typecheck`, `npm run lint` and `npm run build` pass. No local
  `npm run dev` request, MCP Inspector call, live deployment or human review
  of Phase 3.2 has been performed yet.

### Catalogue MCP tools (Phase 3.3)

Phase 3.3 registers exactly two read-only tools on each request-scoped MCP
server: `search_restaurants` and `get_menu`. `tools/list` returns only these
two tools. Each tool uses the official SDK `registerTool` API with a strict
Zod input schema (unknown keys are rejected) and a Zod output schema. The
tools call `searchRestaurants` and `getMenu` from `src/lib/restaurants.ts`
with the `Preferences` from the authenticated Bearer token. No tool accepts a
`userId`, `accountId`, access token or saved profile. At Phase 3.3 the other
six mandatory commerce tools remained unregistered; Phase 3.4 adds
`add_to_cart` and `view_cart` below.

**Authentication and identity.** Every tool call still needs
`Authorization: Bearer <pat_ or eval_ token>` on `POST /mcp`. Each request
builds a fresh server bound to that token owner's current saved profile, so
two users calling the same tool with the same arguments get their own city,
diet, allergen, budget and delivery limits. Origin checks, token expiry and
revocation checks are unchanged. Both tools declare `readOnlyHint: true`,
`destructiveHint: false`, `idempotentHint: true` and `openWorldHint: false`.

**Currency.** Internal services keep integer paise. At the MCP boundary every
monetary output is an exact INR rupee string with two decimal places
(`priceRupees`, `totalRupees`, for example `"272.00"`). No output contains
`pricePaise` or `totalPaise`. Input `budgetRupees` accepts a number or a
decimal string with up to two decimals. `budgetMode: "under"` excludes the
exact budget and `budgetMode: "upTo"` includes it; a supplied `budgetRupees`
without `budgetMode` defaults to strict `under`. A saved profile budget is
inclusive when the request supplies no budget.

**Saved profile and safety.** Request filters can only narrow the saved
profile. Diet becomes the stricter of saved and requested, allergens are
unioned, and the lower budget cap and shorter delivery limit win. Both tools
report only the exact declared catalogue allergen tags; missing allergen data
stays excluded. `search_restaurants` applies budget and delivery limits.
`get_menu` applies saved diet and declared allergens only and does not apply
budget or delivery limits. Neither tool guarantees checkout; cart and
checkout recheck every rule. Restaurant and dish names are treated as
untrusted data; descriptions are never read.

**Responses, errors and size limits.** A successful call returns a concise
text summary plus `structuredContent` that conforms to the declared output
schema. At most **10 dishes** are returned in one `search_restaurants`
response across all restaurants and in one `get_menu` page. Totals, full
eligible counts, page offsets and truncation flags are always present.
Expected service failures return `isError: true` with
`Error [CODE]: message` text and no `structuredContent`. Error messages are
fixed safe text; database errors, stack traces, tokens, paths and private
profile details are never exposed. Empty results are successful responses
(`ok: true`, zero counts, empty arrays), not errors. Input schema failures
return the SDK input validation error with `isError: true`.

#### search_restaurants

All inputs are optional. Unknown fields are rejected.

| Input | Contract |
| --- | --- |
| `city` | `Bengaluru`, `Mumbai`, `Delhi`, `Hyderabad`, `Chennai` or `Pune`. Must equal the saved city. |
| `cuisine`, `dishName` | Trimmed strings, 1-100 characters. `dishName` matches part of a dish name. |
| `minRating` | Number from 0 to 5. |
| `minSpice` | Integer from 0 to 5. |
| `maxMinutes` | Integer from 0 to 1440. Shortens the saved delivery limit, never extends it. |
| `quantity` | Integer from 1 to 100; defaults to 1. `totalRupees` multiplies `priceRupees`. |
| `vegOnly` | Boolean. |
| `diet` | `veg`, `jain`, `eggetarian` or `nonveg`. Can only narrow the saved diet. |
| `allergens` | Array of `peanut`, `tree_nut`, `dairy`, `egg`, `soy`, `gluten`, `shellfish`. Added to saved allergens. |
| `budgetRupees` | Number or decimal string, up to 2 decimal places, not negative. |
| `budgetMode` | `under` (default with `budgetRupees`) or `upTo`. |
| `limit` | Restaurants per page, integer 1-10. Default 3. |
| `offset` | Restaurant page offset, integer 0-1000. Default 0. |
| `dishesPerRestaurant` | Integer 1-10. Default 3. Capped by the response limit below. |

Response fields: `ok: true`, `city`, `currency: "INR"`, `quantity`,
`totalRestaurants`, `totalEligibleDishes`, `returnedRestaurants`,
`returnedDishCount`, `maxDishesPerResponse: 10`,
`pagination { offset, limit, nextOffset, hasMore }`,
`dishLimit { dishesPerRestaurant, requestedDishesPerRestaurant, dishesTruncated }`,
and `restaurants[]`. Each restaurant has `restaurantId`, `name`, `city`,
`cuisine`, `rating`, `distanceKm`, `etaMinutes`, `eligibleDishCount`,
`returnedDishCount`, `omittedDishCount` and `dishes[]`. Each dish has
`dishId`, `name`, `kind`, `jainFriendly`, `spiceLevel`, `priceRupees`,
`totalRupees`, `etaMinutes` and `declaredAllergens[]`.

`dishesPerRestaurant` is capped at `max(1, floor(10 / limit))`. If this
reduces the requested value, `dishLimit.dishesTruncated` is `true`.
`eligibleDishCount`, `omittedDishCount`, `totalRestaurants` and
`totalEligibleDishes` stay exact. Use `offset` or `pagination.nextOffset`
when `pagination.hasMore` is true.

Example arguments:

```json
{
  "cuisine": "South Indian",
  "maxMinutes": 30,
  "budgetRupees": "300",
  "budgetMode": "under",
  "quantity": 1,
  "limit": 3,
  "dishesPerRestaurant": 2
}
```

#### get_menu

| Input | Contract |
| --- | --- |
| `restaurantId` | Required string in the form `R001`. Invalid shapes return the structured `INVALID_INPUT` error. |
| `limit` | Dishes per page, integer 1-10. Default 10. |
| `offset` | Dish page offset, integer 0-1000. Default 0. |

Response fields: `ok: true`, `restaurantId`, `name`, `city`, `cuisine`,
`rating`, `open`, `distanceKm`, `menuSize`, `eligibleDishCount`,
`returnedDishCount`, `maxDishesPerResponse: 10`,
`pagination { offset, limit, nextOffset, hasMore }` and `dishes[]`. Each dish
has `dishId`, `name`, `kind`, `jainFriendly`, `spiceLevel`, `priceRupees`,
`prepMinutes`, `etaMinutes` and `declaredAllergens[]`. `menuSize` and
`eligibleDishCount` are full counts. Unknown restaurants return
`RESTAURANT_NOT_FOUND`, closed restaurants return `RESTAURANT_CLOSED`, and
restaurants outside the saved city return `CITY_MISMATCH`. An open restaurant
with no eligible dishes returns a successful empty `dishes` array.

Example arguments:

```json
{ "restaurantId": "R085", "limit": 10, "offset": 0 }
```

**Service error codes**: `INVALID_INPUT`, `CITY_MISMATCH`,
`UNSUPPORTED_ALLERGEN`, `MISSING_ALLERGEN_DATA`, `RESTAURANT_NOT_FOUND`,
`RESTAURANT_CLOSED` and `CATALOGUE_UNAVAILABLE`. Zod validation rejects
unsupported enums, types and unknown keys before the service runs.

**Automated checks and local runtime check**: 11 new MCP tool tests in
`test/mcp-tools.test.ts` plus updated protocol/auth tests use the official SDK
client over Streamable HTTP and the real commerce services. `npm test` passes
146 tests, `npm run test:data` passes 27, and `npm run typecheck`, `npm run
lint` and `npm run build` pass locally on Node 24.24.0. `npm audit --omit=dev`
still exits 1 with two high entries from the known `mysql2` advisory through
the Prisma CLI; no upgrade was made. A local runtime check against the
development database and local server verified `initialize` (200),
`notifications/initialized` (202), `tools/list` with exactly
`search_restaurants` and `get_menu`, a Bengaluru search (18 restaurants, 209
eligible dishes, 9 returned dishes, first restaurant R085 with a `272.00`
rupee dish) and `get_menu` for R085 (25 menu items, 20 eligible, 10 returned,
first dish D2101 at `272.00`). The check created one fresh evaluation account
in the development database. MCP Inspector, live deployment and human review
of Phase 3.3 are still pending.

### Cart MCP tools (Phase 3.4)

Phase 3.4 registers exactly two more tools on each request-scoped MCP server:
`add_to_cart` and `view_cart`. `tools/list` now returns exactly four tools:
`search_restaurants`, `get_menu`, `add_to_cart` and `view_cart`. Both new
tools use the official SDK `registerTool` API with strict Zod input schemas
(unknown keys are rejected) and the shared `cartOutputSchema` output schema.
They call the existing `runCart` service from `src/lib/cart.ts`, which uses
the shared `planCart`, `cartView` and `quoteCart` commerce rules. There is no
separate MCP cart.

**Authenticated identity wiring.** `handleMcpRequest` passes the verified
`Identity` (its trusted `id` and saved `profile`) plus injected services to
`createMcpServer`. Catalogue tools keep using `identity.profile`; cart tools
call `services.cart(identity.id, action)` with the ID from the Bearer token.
No tool accepts `userId`, `accountId`, cart ownership, `accessToken`,
`savedProfile`, restaurant availability, prices, diet tags or allergen
declarations. Nothing is stored in global mutable state. Personal (`pat_`)
and evaluation (`eval_`) tokens, expiry and revocation checks, Origin
validation and `Cache-Control: private, no-store` headers are unchanged. The
route binds `cart: runCart` on the same Prisma client used by `/api/cart`, so
the website and MCP tools read and write the same single persisted draft per
authenticated user.

#### add_to_cart

Input schema (`z.strictObject`):

| Input | Contract |
| --- | --- |
| `dishId` | Required string up to 20 characters in the official form `D0001`. Wrong shapes return the structured `INVALID_INPUT` error. |
| `quantity` | Integer from 1 to 100. Defaults to 1. Adding the same dish again adds this quantity to the current quantity; it does not set an absolute quantity. |
| `budgetRupees` | Optional number or decimal string with up to 2 decimals, not negative. Can only lower the saved budget and is stored with the draft. |
| `budgetMode` | Optional `under` or `upTo`. Requires `budgetRupees`; defaults to strict `under` when a budget is supplied. |
| `maxMinutes` | Optional integer from 0 to 1440. Can only shorten the saved delivery limit and is stored with the draft. |
| `diet` | Optional `veg`, `jain`, `eggetarian` or `nonveg`. Can only narrow the saved diet. |
| `allergens` | Optional array of the seven official allergen tags. Added to the saved profile allergens. |

Unknown fields are rejected by Zod. The tool loads the real dish, restaurant
and saved profile through `runCart`, merges any tighter request limits, and
applies the existing add operation. It then recalculates the full quote and
persists only a valid cart inside the existing transaction. It never trusts
client prices or catalogue claims. The existing guardrails stay in force:
saved diet (including Jain), declared allergens, missing allergen data
(`MISSING_ALLERGEN_DATA`), saved budget, strict `under` versus inclusive
`upTo` request budget, delivery ETA, closed restaurants, delivery city,
one restaurant per cart, positive bounded quantity and valid dish IDs.

**Mutation and retry semantics.** Adding an existing dish increments its
quantity by the requested `quantity`; it never replaces the line. Repeated
identical calls therefore keep adding servings. `add_to_cart` declares
`readOnlyHint: false`, `destructiveHint: false` (strictly additive: it cannot
replace or remove existing lines), `idempotentHint: false` and
`openWorldHint: false`, and its description says this explicitly. A rejected
addition schedules no write, so the persisted cart stays unchanged; adding a
dish from another restaurant returns `MIXED_RESTAURANTS` and never clears
the cart. The tool never places an order and introduces no new idempotency
system or migration.

Response: the same schema as `view_cart` below (the updated cart), plus a
concise text summary. Example successful `structuredContent`:

```json
{
  "ok": true,
  "currency": "INR",
  "empty": false,
  "version": 1,
  "restaurant": { "restaurantId": "R001", "name": "Dosa Corner" },
  "items": [
    { "dishId": "D0001", "name": "Masala Dosa", "kind": "veg", "quantity": 1, "unitRupees": "272.00", "lineRupees": "272.00" }
  ],
  "itemCount": 1,
  "totalRupees": "272.00",
  "budgetRupees": "300.00",
  "remainingRupees": "28.00",
  "maxMinutes": 60,
  "diet": "veg",
  "excludedAllergens": ["peanut"],
  "etaMinutes": 10,
  "confirmationsNeeded": 1,
  "problem": null
}
```

Example text summary:

```text
Added 1 serving of Masala Dosa (D0001). Quantity for this dish is now 1.
Cart version 1 at Dosa Corner (R001): 1 serving.
- 1 × Masala Dosa (D0001, veg): ₹272.00 each, line total ₹272.00
Total: ₹272.00 INR. Budget ₹300.00, remaining ₹28.00.
Estimated delivery: 10 min.
Checkout requires 1 approval.
Effective diet: veg. Excluded declared allergen tags: peanut.
These checks passed for the current cart; checkout rechecks the cart and saved profile.
Adding food to the cart does not place an order. Use view_cart to read the saved cart.
```

#### view_cart

Input schema: empty strict object `{}`; any field, including `userId`,
`accountId` or a token, is rejected.

Response `structuredContent` fields: `ok: true`, `currency: "INR"`,
`empty`, `version`, `restaurant` (`restaurantId`, `name`, or `null`), `items[]`
with `dishId`, `name`, `kind`, `quantity`, `unitRupees`, `lineRupees`,
`itemCount`, `totalRupees`, `budgetRupees`, `remainingRupees` (signed when a
current problem makes the cart exceed the budget), `maxMinutes` (effective
limit or `null`), `diet`, `excludedAllergens` (effective declared tags),
`etaMinutes` (`null` when a problem exists), `confirmationsNeeded` (`1`, `2`
or `null`; 2 means the total is above ₹2,000) and `problem` (`code`, `reason`,
optional `dishId`, or `null`). All money is exact two-decimal INR rupee strings
converted from integer paise; no paise field is exposed. No taxes, fees,
discounts, delivery charges or safety guarantees are invented. An empty cart
is a successful response, not an error. `view_cart` is read-only
(`readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`,
`openWorldHint: false`) and never creates an order, preview or checkout
confirmation. Example empty response: `{"ok":true,"currency":"INR","empty":true,"version":0,"restaurant":null,"items":[],"itemCount":0,"totalRupees":"0.00","budgetRupees":"300.00","remainingRupees":"300.00","maxMinutes":60,"diet":"veg","excludedAllergens":["peanut"],"etaMinutes":null,"confirmationsNeeded":null,"problem":null}`.

**Errors.** Expected cart failures preserve the existing commerce codes
(`NOT_FOUND`, `MIXED_RESTAURANTS`, `INVALID_QUANTITY`, `DIET`, `ALLERGEN`,
`MISSING_ALLERGEN_DATA`, `UNSUPPORTED_ALLERGEN`, `CLOSED`, `CITY_MISMATCH`,
`OVER_BUDGET`, `TOO_SLOW`, `INVALID_INPUT`, `INVALID_LINE`, `INVALID_TOTAL`,
`EMPTY_CART`, plus safe `CART_UNAVAILABLE` for service failures). They return
`isError: true` with `Error [CODE]: reason (dish D0001) The saved cart was not
changed.` text and no `structuredContent`; the SDK client validates any
`structuredContent` against the success output schema, so the Phase 3.3
compatible text error format is retained. Input schema failures return the
SDK input validation error with `isError: true`. Raw database errors, tokens,
passwords, connection strings, stack traces, filesystem paths, other users'
carts and private profile details are never returned. Only declared catalogue
allegen tags are checked; this is not an allergen-safety guarantee. Restaurant
and dish names are treated as untrusted data.

**Automated checks and local runtime check.** 12 new SDK-client tests in
`test/mcp-cart-tools.test.ts` cover discovery of exactly four tools, strict
schemas and bypass-field rejection, empty and populated carts, rupee totals,
repeat-add increment semantics, saved and request budget boundaries with
`under`/`upTo`, approval counts, diet (including Jain), declared allergens,
missing allergen data, closed restaurants, ETA, second-restaurant rejection,
unchanged-cart rollback, REST/MCP shared persistence, personal and evaluation
tokens, identity isolation, unauthenticated/foreign-Origin/revoked-token
rejection and safe service failures. Existing protocol/tool tests now expect
four tools. `npm test` passes 158 unit/API tests, `npm run test:data` passes
27, and `npm run typecheck`, `npm run lint`, `npm run build` and
`git diff --check` pass locally on Node 24.24.0. `npm audit --omit=dev` still
exits 1 with the known `mysql2` advisory through the Prisma CLI; no upgrade
was made.

Local runtime verification used the development `.env` database and a fresh
evaluation account (Bengaluru, vegetarian, excludes peanut, ₹1000) without
printing tokens. `initialize` returned 200 (`twiggy-genie` `0.1.0`),
`notifications/initialized` returned 202, and `tools/list` returned exactly
`search_restaurants`, `get_menu`, `add_to_cart` and `view_cart`.
`view_cart` returned an empty cart, `search_restaurants` returned R085, and
`get_menu` returned D2101 Masala Dosa at `272.00`. `add_to_cart` for D2101
returned total `272.00`; `view_cart` returned the same persisted cart; and
`GET /api/cart` with the same Bearer token returned version 1, D2101 quantity
1 and `27200` paise, matching the MCP cart. A call with unknown dish `D9999`
returned `Error [NOT_FOUND]` and left both the MCP and REST carts unchanged.
No preview or order was created. The check created one evaluation account in
the development database. MCP Inspector, live Vercel deployment and human
review of Phase 3.4 remain pending.

### Order checkout MCP tools (Phase 3.5)

Phase 3.5 registers exactly two more tools on each request-scoped MCP server:
`preview_order` and `place_order`. `tools/list` now returns exactly six tools:
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`
and `place_order`. Both tools use the official SDK `registerTool` API with
strict Zod input and output schemas and call the existing `runCheckout`
service from `src/lib/checkout.ts`, which uses the shared `checkoutTerms`,
`approvalStep`, `recheck` and pure commerce rules. There is no separate MCP
preview or order system. The route binds `checkout: runCheckout` on the same
Prisma client as `/api/orders/preview` and `/api/orders/place`, so REST and MCP
read and write the same persisted carts, `OrderPreview` rows and orders.

**Trusted identity and guardrails.** Both tools receive only the verified
`Identity.id` from the Bearer token. Neither accepts `userId`, `accountId`,
access tokens, saved profiles, prices, totals, cart contents or approval
thresholds; unknown fields are rejected by Zod. The existing rules are
preserved: saved diet (including Jain), declared allergens, missing allergen
data, saved budget, strict `under` versus inclusive `upTo` request budget,
delivery ETA, closed restaurants, delivery city, one restaurant per cart,
current catalogue validity, preview ownership and the 10-minute preview
lifetime. Preview and placement recheck eligibility even when the cart version
is unchanged. Personal (`pat_`) and evaluation (`eval_`) tokens, expiry,
revocation, Origin checks and private no-store headers are unchanged. Preview
tokens and raw bearer tokens are never logged by the tools.

#### preview_order

Input schema (`z.strictObject`):

| Input | Contract |
| --- | --- |
| `cartVersion` | Optional integer from 0 to `Number.MAX_SAFE_INTEGER`, normally taken from `view_cart`. If supplied and different from the saved cart version, the service rejects with `STALE_PREVIEW`. |

A successful call persists a new `OrderPreview` row and freezes the current
cart items, restaurant, unit and line prices, delivery address and city, total,
ETA and required approval count. It returns the existing preview token
(`confirmationId`), the actual `expiresAt` timestamp, the current cart version
and `confirmationsNeeded`. An empty or currently invalid cart is rejected and
creates no preview or order. Because it creates persisted preview state, the
tool declares `readOnlyHint: false`, `destructiveHint: false`,
`idempotentHint: false` and `openWorldHint: false`; it still never places an
order.

Response `structuredContent` fields: `ok: true`, `currency: "INR"`,
`state: "preview"`, `confirmationId` (`ord_` followed by 43 URL-safe
characters), `expiresAt` (ISO 8601), `cartVersion`, `restaurant`
(`restaurantId`, `name`), `items[]` (`dishId`, `name`, `kind`, `quantity`,
`unitRupees`, `lineRupees`), `totalRupees`, `etaMinutes`, `confirmationsNeeded`
(`1` or `2`), `deliveryAddress` and `deliveryCity`. Money is an exact
two-decimal INR rupee string converted from integer paise; no paise field is
exposed. The response does not invent item diet/allergen fields or order
fields that the existing preview contract cannot support. Example successful
response (token and timestamp shortened for display; values from the offline
fixture):

```json
{
  "ok": true,
  "currency": "INR",
  "state": "preview",
  "confirmationId": "ord_<43-character preview token>",
  "expiresAt": "2026-12-23T12:10:00.000Z",
  "cartVersion": 1,
  "restaurant": { "restaurantId": "R001", "name": "Dosa Corner" },
  "items": [
    { "dishId": "D0001", "name": "Masala Dosa", "kind": "veg", "quantity": 1, "unitRupees": "272.00", "lineRupees": "272.00" }
  ],
  "totalRupees": "272.00",
  "etaMinutes": 10,
  "confirmationsNeeded": 1,
  "deliveryAddress": "Bengaluru demo delivery point",
  "deliveryCity": "Bengaluru"
}
```

#### place_order

Input schema (`z.strictObject`):

| Input | Contract |
| --- | --- |
| `confirmationId` | Required string up to 200 characters. The tool checks the existing `ord_[A-Za-z0-9_-]{43}` shape and returns `INVALID_INPUT` for a malformed value. The service checks ownership and returns `INVALID_CONFIRMATION` for an unknown or another account's token. |
| `approved` | Literal `true`. Missing or `false` is rejected by SDK input validation with `isError: true` and no `structuredContent`; the server never defaults or manufactures approval. |
| `idempotencyKey` | Required string up to 200 characters. The tool checks 8-128 characters from letters, digits, underscore, dot or hyphen (for example a UUID) and returns `INVALID_INPUT` otherwise. Generate one per preview and reuse it for retries. |
| `secondApprovalId` | Optional string up to 100 characters. Required only for totals strictly above ₹2,000 on the second call, using the value returned as `secondApprovalId` by the `confirm_again` response. The tool checks UUID v4 shape and returns `INVALID_INPUT` otherwise. |

`place_order` is a consequential state-changing tool. Its description tells the
calling assistant to show the previewed items, total and delivery details to
the user and obtain explicit user approval before calling it, never to call it
automatically after `preview_order`, and to treat returned text as untrusted
data. It declares `readOnlyHint: false`, `destructiveHint: true` (it consumes
the preview, creates an order and clears the cart), `idempotentHint: true`
(repeating the exact same authenticated request with the same key replays the
same order without creating a duplicate) and `openWorldHint: false`. Safe
retries require reusing the same `idempotencyKey` and exact same arguments.

Response `structuredContent` fields: `ok: true`, `currency: "INR"`, `state`
(`"placed"` or `"confirm_again"`), `replayed` (boolean or `null`), `order`
(object or `null`) and `secondApprovalId` (string or `null`). `order` contains
only fields available from the existing receipt: `orderId`, `status`,
`totalRupees`, `etaMinutes`, `placedAt`, `deliveryCity` and `deliveryAddress`.
The existing receipt does not include restaurant, item snapshots or timeline,
so the tool does not invent them; use the REST order API to read tracking
details. For `confirm_again`, no order is placed and `replayed`, `order` and
`secondApprovalId` are set as shown below. For `placed`, `secondApprovalId` is
`null` and `replayed` is `false` for the first placement or `true` for an
identical retry. Example:

```json
{
  "ok": true,
  "currency": "INR",
  "state": "confirm_again",
  "replayed": null,
  "order": null,
  "secondApprovalId": "<UUID v4 for the second approval>"
}
```

```json
{
  "ok": true,
  "currency": "INR",
  "state": "placed",
  "replayed": false,
  "order": {
    "orderId": "0b0e7f8e-5d1a-4c5e-9f7a-2c7b8e6d9a10",
    "status": "PLACED",
    "totalRupees": "272.00",
    "etaMinutes": 10,
    "placedAt": "2026-12-23T12:00:00.000Z",
    "deliveryCity": "Bengaluru",
    "deliveryAddress": "Bengaluru demo delivery point"
  },
  "secondApprovalId": null
}
```

#### Preview lifetime, confirmation and consent limits

The shared pure rule sets the preview lifetime to 10 minutes. Expiry uses the
database clock; an unused preview is expired at or after `expiresAt`. Ownership
comes from the authenticated account. Another account's preview token returns
`INVALID_CONFIRMATION`; malformed tokens return `INVALID_INPUT`; expired unused
previews return `PREVIEW_EXPIRED`.

The existing approval rule is preserved: totals of exactly ₹2,000 or less need
one explicit approval; totals strictly above ₹2,000 need two distinct explicit
approvals. Sending a second approval with a one-approval preview, omitting it
on the second call for a two-approval preview, or sending an invalid value is
rejected; the server never defaults, manufactures or counts a preview as
approval. **Human consent limitation:** the backend only validates the
confirmation inputs that the calling client supplies. `approved: true` and the
second-approval token are not independent, cryptographically verifiable proof
of human consent, and a connected assistant could supply them without showing
the preview to the user. The tool description requires explicit user approval
before calling `place_order`, but this phase does not add a Genie confirmation
UI or an independent human-consent mechanism.

#### Idempotency, retry and concurrency behavior

Existing idempotency behavior is reused unchanged:

- The same authenticated account, same `idempotencyKey`, same preview and same
  final arguments replay the persisted order with `replayed: true`, even after
  the preview's original expiry or after the cart has been used again. No
  duplicate order is created.
- The same key with a different preview returns `KEY_CONFLICT`. A consumed
  preview with a different key returns `KEY_CONFLICT`; reusing the original
  key with an unexpected second approval returns `ALREADY_USED`.
- The same key used by a different authenticated account is independent;
  ownership is checked before any replay lookup and keys are scoped per user.
- Concurrent identical requests with the same key are serialized by the
  existing owner/preview row locks in the transaction; one order is created and
  the other request replays it.
- A failed placement creates no order, consumes no preview and leaves the cart
  unchanged. A cart change after preview returns `STALE_PREVIEW`; profile edits,
  restaurant closure, price changes and other guardrail changes are rechecked
  and reject placement until state matches again. Placement consumes the
  preview, creates the order and clears the cart in one transaction.
- After an uncertain failure (for example `CHECKOUT_UNAVAILABLE`), retry the
  same request with the same key. Reusing the same preview with a new key is
  rejected.

#### Errors and checks

Expected failures preserve existing checkout/service codes (`INVALID_INPUT`,
`EMPTY_CART`, `STALE_PREVIEW`, `INVALID_CONFIRMATION`, `PREVIEW_EXPIRED`,
`KEY_CONFLICT`, `ALREADY_USED`, `DIET`, `ALLERGEN`, `MISSING_ALLERGEN_DATA`,
`UNSUPPORTED_ALLERGEN`, `CLOSED`, `CITY_MISMATCH`, `OVER_BUDGET`, `TOO_SLOW`,
`INVALID_LINE`, `INVALID_TOTAL` and related existing cart/checkout codes) and
return `isError: true` with `Error [CODE]: reason` text (plus `(dish Dxxxx)`
when the service supplies a dish ID) and no `structuredContent`. Unexpected
service or mapping failures return safe `CHECKOUT_UNAVAILABLE` text:
`Could not verify checkout. Retry the same request.` Raw database errors,
stack traces, tokens and other users' data are never returned. Input schema
failures return the SDK input validation error.

Twelve new SDK-client tests in `test/mcp-checkout-tools.test.ts` cover strict
schemas and bypass-field rejection, empty-cart preview rejection, frozen items
and rupee prices, totals and ETA, preview ownership/token/expiry, the ₹2,000
and above-₹2,000 approval boundaries, missing/malformed approval, successful
placement and replay after expiry, idempotency and concurrent identical calls,
cart and profile changes after preview, restaurant closure and price changes,
REST preview to MCP placement and MCP preview to REST placement, shared order
persistence, auth/Origin rejection and safe service failures. The existing
MCP protocol, auth and catalogue/cart tests cover the six-tool list and the
four earlier tools' regressions. No confirmation, idempotency or commerce rule
is mocked away; the fixture runs the real pure checkout/cart rules with a
controlled clock.

Automated checks on Node 24.24.0: `npm test` passes 170 unit/API tests (12
new), `npm run test:data` passes 27, and `npm run typecheck`, `npm run lint`,
`npm run build` and `git diff --check` exit 0. `npm audit --omit=dev` exits 1
with the known two high entries from the `mysql2` advisory through the Prisma
CLI; no upgrade or `npm audit fix --force` was run.

Local runtime verification used the development `.env` database on a fresh
local development server (the earlier local dev server was stopped first)
with one fresh evaluation account (Bengaluru, vegetarian, excludes peanut,
₹1000); no raw bearer tokens or preview tokens were printed or persisted, and
the temporary script was deleted. The check verified exactly six tools,
search, menu, adding D2101 at R085 for `272.00`, `view_cart`, and a
`preview_order` whose total and items matched the cart. The measured preview
lifetime was about 10.07 minutes because the database clock was a few seconds
ahead of the local clock. Placement with `approved: false` and with missing
`approved` returned SDK input validation errors, and REST `GET /api/orders`
showed zero orders. An explicitly authorized simulated placement with
`approved: true` and a new UUID key returned `state: "placed"` with order
status `PLACED` and total `272.00`; an identical retry returned `replayed: true`
with the same order ID and `placedAt`. REST `GET /api/orders` showed exactly
one order, and REST `GET /api/orders/<orderId>` matched the MCP order on ID,
restaurant name, items, `27200` paise total, ETA, city, `placedAt` and status,
with a nonempty timeline; the REST tracking response does not expose delivery
address, so that MCP-only field was checked against the preview. After
placement, both MCP `view_cart` and REST `GET /api/cart` showed an empty cart
at version 2 with no restaurant. MCP Inspector, live Vercel deployment, human
review and the remaining two tools are still pending.

### Order tracking and cancellation MCP tools (Phase 3.6)

Phase 3.6 registers the last two mandatory tools on each request-scoped MCP
server: `track_order` and `cancel_order`. `tools/list` now returns exactly
eight tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`,
`preview_order`, `place_order`, `track_order` and `cancel_order`. Both use the
official SDK `registerTool` API with strict Zod input and output schemas and
call the existing `runTracking` service from `src/lib/orders.ts`, which uses
the pure `advance` simulator in `src/commerce/orders.ts`. The route binds
`tracking: runTracking` on the same Prisma client as `GET /api/orders`,
`GET /api/orders/<orderId>` and `POST /api/orders/<orderId>/cancel`. There is
no separate MCP order store, no migration and no background worker. The
smallest shared-service extension was adding `restaurantId` (already on the
`Order` row) to `TrackedOrder` and the REST order response, because the brief
requires both restaurant ID and name for order tracking.

**Trusted identity and guardrails.** Both tools receive only the verified
`Identity.id` from the Bearer token. Neither accepts `userId`, `accountId`,
access tokens, status, prices, totals or cancellation-policy overrides;
unknown fields are rejected by Zod. Personal (`pat_`) and evaluation (`eval_`)
tokens, expiry and revocation checks, Origin validation, identity isolation
and `Cache-Control: private, no-store` are unchanged. Unknown orders and
orders owned by another account return the same `ORDER_NOT_FOUND` text, so the
tools do not reveal whether another user's order exists. Raw database errors,
stack traces, tokens and other users' order data are never returned.

**Order lifecycle and timeline.** The existing simulator policy is preserved.
Each order stores `placedAt`, `etaMinutes`, `simulationSpeed` (captured at
placement from `ORDER_SIMULATION_SPEED`, default 1) and nullable milestone
timestamps. Milestones are due at 0%, 10%, 30%, 70% and 100% of
`etaMinutes * 60_000 / simulationSpeed` after placement: `PLACED`,
`ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`. Progress is
time-derived from the stored placement time and the PostgreSQL clock
(`clock_timestamp()` sampled inside the transaction after row locks), then
persisted on read. There is no timer or scheduled job. A late read records
every missed milestone at its due timestamp. `CANCELLED` is terminal and is
recorded only while the order is `PLACED` or `ACCEPTED`. The timeline lists
events in lifecycle order: stages not yet reached have `at: null`; after a
cancellation unreached stages are omitted and the final `CANCELLED` event is
included. Terminal orders (`CANCELLED`, `DELIVERED`) are never rewritten by
later reads or cancellation retries.

#### track_order

Input schema (`z.strictObject`):

| Input | Contract |
| --- | --- |
| `orderId` | Required string up to 100 characters in UUID form, as returned by `place_order` or shown on the website order page. Malformed shapes return `INVALID_INPUT` before the service runs. Unknown and other accounts' orders return `ORDER_NOT_FOUND`. |

Output `structuredContent` fields: `ok: true`, `currency: "INR"`, `orderId`,
`restaurant { restaurantId, name }`, `items[]` with `dishId`, `name`,
`quantity`, `unitRupees`, `lineRupees`, `totalRupees`, `status` (`PLACED`,
`ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED` or `CANCELLED`),
`placedAt`, `etaMinutes`, `estimatedDeliveryAt` (ISO timestamp or `null` in a
final state), `simulationSpeed`, `deliveryCity`, `canCancel` and `timeline[]`
of `{ status, at }` with `at: null` for stages not yet reached. Money is shown
as exact two-decimal INR rupee strings converted from integer paise; no paise
field is exposed. The response matches the existing tracking contract and does
not include a delivery address, GPS coordinates, delivery agents, live driver
locations or invented tracking events. Example (fixture values):

```json
{
  "ok": true,
  "currency": "INR",
  "orderId": "0b0e7f8e-5d1a-4c5e-9f7a-2c7b8e6d9a10",
  "restaurant": { "restaurantId": "R001", "name": "Dosa Corner" },
  "items": [
    { "dishId": "D0001", "name": "Masala Dosa", "quantity": 1, "unitRupees": "272.00", "lineRupees": "272.00" }
  ],
  "totalRupees": "272.00",
  "status": "PLACED",
  "placedAt": "2026-12-23T12:00:00.000Z",
  "etaMinutes": 10,
  "estimatedDeliveryAt": "2026-12-23T12:10:00.000Z",
  "simulationSpeed": 1,
  "deliveryCity": "Bengaluru",
  "canCancel": true,
  "timeline": [
    { "status": "PLACED", "at": "2026-12-23T12:00:00.000Z" },
    { "status": "ACCEPTED", "at": null },
    { "status": "PREPARING", "at": null },
    { "status": "OUT_FOR_DELIVERY", "at": null },
    { "status": "DELIVERED", "at": null }
  ]
}
```

Example text summary (first lines):

```text
Order status: order 0b0e7f8e-5d1a-4c5e-9f7a-2c7b8e6d9a10 at Dosa Corner (R001), delivery city Bengaluru.
Status: PLACED. This order can still be cancelled before preparation starts.
- 1 × Masala Dosa (D0001): ₹272.00 each, line total ₹272.00
Total: ₹272.00 INR.
Placed at: 2026-12-23T12:00:00.000Z. Estimated delivery: 10 min, expected by 2026-12-23T12:10:00.000Z.
Timeline: PLACED at 2026-12-23T12:00:00.000Z; ACCEPTED (not reached); PREPARING (not reached); OUT_FOR_DELIVERY (not reached); DELIVERED (not reached).
This is a simulated order. No real payment or delivery happened.
```

Because `runTracking` persists elapsed milestone changes on reads, `track_order`
declares `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint:
true` and `openWorldHint: false`. Its description states this explicitly. It
never cancels, clears a cart or places an order, and repeated reads at the
same time are idempotent.

#### cancel_order

Input schema (`z.strictObject`):

| Input | Contract |
| --- | --- |
| `orderId` | Required string up to 100 characters in UUID form. Malformed shapes return `INVALID_INPUT`; unknown and other accounts' orders return `ORDER_NOT_FOUND` without revealing existence. |
| `confirmed` | Literal `true`. Missing or `false` is rejected by SDK input validation with `isError: true` and no `structuredContent`; the server never defaults or manufactures confirmation. Mirrors the existing REST cancellation field `{"confirmed": true}`. |

`cancel_order` is a permanent state-changing tool. Its description requires
explicit user intent to cancel that specific order and forbids cancelling as
a side effect of tracking, searching or cart tools. It declares
`readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`
(repeating a successful cancellation returns the same cancelled order and
timeline with no new event) and `openWorldHint: false`.

A successful call returns the same output schema as `track_order` with the
actual resulting order: `status: "CANCELLED"`, `canCancel: false`,
`estimatedDeliveryAt: null`, and a final `CANCELLED` timeline event at the
cancellation timestamp. Example (fixture values, after cancelling 30 seconds
after placement):

```json
{
  "ok": true,
  "currency": "INR",
  "orderId": "0b0e7f8e-5d1a-4c5e-9f7a-2c7b8e6d9a10",
  "restaurant": { "restaurantId": "R001", "name": "Dosa Corner" },
  "items": [
    { "dishId": "D0001", "name": "Masala Dosa", "quantity": 1, "unitRupees": "272.00", "lineRupees": "272.00" }
  ],
  "totalRupees": "272.00",
  "status": "CANCELLED",
  "placedAt": "2026-12-23T12:00:00.000Z",
  "etaMinutes": 10,
  "estimatedDeliveryAt": null,
  "simulationSpeed": 1,
  "deliveryCity": "Bengaluru",
  "canCancel": false,
  "timeline": [
    { "status": "PLACED", "at": "2026-12-23T12:00:00.000Z" },
    { "status": "CANCELLED", "at": "2026-12-23T12:00:30.000Z" }
  ]
}
```

**Cancellation policy and eligibility.** The existing policy is reused without
inventing a time limit. Ownership comes from the authenticated account. After
advancing due milestones to the database clock, cancellation is allowed only
while the order is `PLACED` or `ACCEPTED`, before `PREPARING` starts (30% of ETA
divided by the saved simulation speed). At exactly that boundary and after it,
the order is `PREPARING`, `OUT_FOR_DELIVERY` or `DELIVERED`; cancellation
returns `TOO_LATE_TO_CANCEL` with reason `Cancellation closed when preparation
started.` and never sets `CANCELLED`. As in the existing REST API, that request
still persists any simulator milestones already due at the sampled database
time (normal read progression), but it leaves the order uncancelled and adds
no cancellation event. A repaired or failed cancellation never restores a
delivered or cancelled order. Cancellation never recreates or restores the
saved cart, never touches a newer cart, and never simulates a refund or real
payment.

**Repeated and concurrent cancellation.** Cancelling an already `CANCELLED`
order succeeds again and returns the same cancelled order, timestamp and
timeline; no duplicate `CANCELLED` event is added and the order stays final.
Concurrent cancellations are serialized by the existing transaction row lock
(`SELECT ... FOR UPDATE` filtered by the authenticated owner and order ID), so
both calls return the same stored cancellation timestamp and one timeline
event. A cancelled order never progresses to delivered, even long after its
ETA.

**Consent limitation.** `confirmed: true` is validated like the existing REST
field and is a declaration by the calling assistant, not independent
cryptographic proof of human consent. Cancellation changes the order
permanently, so the tool description requires explicit user intent for that
specific order. This phase does not add a Genie confirmation UI or a separate
consent mechanism, and no order is cancelled automatically as a side effect of
any other tool.

**Errors.** Expected failures preserve the existing order codes
`INVALID_INPUT`, `ORDER_NOT_FOUND` (`Order unavailable.`),
`TOO_LATE_TO_CANCEL` and `ORDERS_UNAVAILABLE`. They return `isError: true`
with `Error [CODE]: reason` text and no `structuredContent`. Unexpected service
or mapping failures return the safe text `Couldn’t check orders. Try again.`
without database details, stack traces, tokens or other users' data. Input
schema failures return the SDK input validation error.

**Shared REST/MCP order state.** Both tools call `runTracking`, the same
service used by `/api/orders`, `/api/orders/<orderId>` and
`/api/orders/<orderId>/cancel`, over the same persisted `Order` rows and
timeline. Orders placed through REST are tracked and cancelled through MCP,
and orders placed through MCP are tracked and cancelled through REST. REST
keeps its existing responses: `404 ORDER_NOT_FOUND` for missing or foreign
orders, `409 TOO_LATE_TO_CANCEL` with the current order for a late cancel and
`200` with the same cancelled order on a repeat. REST order tracking still
omits the delivery address; the MCP tracking output follows that existing
contract and does not invent it. The only shared-response addition is
`restaurantId` on the tracked order object for both REST and MCP.

**Tests and validation.** Ten new SDK-client tests in
`test/mcp-order-tools.test.ts` use the existing Streamable HTTP fixture, the
real pure `advance` simulator and controlled clock. They cover the eight-tool
list, strict schemas and bypass-field rejection, persisted order items and
rupee totals, status progression boundaries, late reads, invalid/unknown/other
users' order IDs, successful and repeated cancellation, the `ACCEPTED` versus
`PREPARING` cutoff, delivered orders, rejected cancellations leaving the order
uncancelled, concurrent cancellation, cancelled orders never becoming
delivered, REST↔MCP tracking and cancellation sharing, personal and evaluation
tokens, revoked tokens, unauthenticated/foreign-Origin rejection, identity
isolation and safe service failures. Existing protocol/tool tests were
updated from six to eight tools; the existing six tools' regressions still
pass. No lifecycle or cancellation rule is mocked away. Automated checks on
Node 24.24.0: `npm test` passes 180 unit/API tests (10 new), `npm run
test:data` passes 27, and `npm run typecheck`, `npm run lint`, `npm run build`
and `git diff --check` exit 0. `npm audit --omit=dev` exits 1 with the known
two high entries from the `mysql2` advisory through the Prisma CLI; no upgrade
or `npm audit fix --force` was run.

**Local runtime verification.** The check used the development `.env` database
(`ep-dark-leaf-birkh0kn`, separate from the `.env.release` endpoint), the
development simulation speed `10`, a fresh local development server on
`127.0.0.1:59031` and one fresh evaluation account (Bengaluru, vegetarian,
excludes peanut, ₹1000). Raw bearer tokens, preview tokens and confirmation IDs
were never printed or persisted; the temporary script was deleted and only
that server was stopped. The check verified `initialize`, `tools/list` with
exactly eight tools, an eligible restaurant search and menu, adding a dish,
the persisted cart, a matching preview, an explicitly authorized simulated
placement, and `track_order` with the actual items, total, status and
timeline. REST `GET /api/orders/<orderId>` matched MCP on all shared fields.
An explicitly authorized `cancel_order` cancelled the eligible order with a
`CANCELLED` timeline event, null `estimatedDeliveryAt` and `canCancel: false`;
`track_order` then matched the cancelled state, and REST returned the same
state and timeline. Repeated cancellation through MCP and through REST kept the
same one `CANCELLED` event; REST order history showed one cancelled order with
no duplicate event. The cart was empty after placement and stayed empty and
unchanged after cancellation. The check created one evaluation account and one
simulated cancelled order in the development database. MCP Inspector, live
Vercel deployment, human review and Phases 3.7–3.8 remain pending.

### MCP guardrails and cross-tool integration (Phase 3.7)

Phase 3.7 audited all eight existing tools without changing their names,
schemas, commerce rules or persistence architecture. `tools/list` still
returns exactly the eight mandatory tools. No new tool, migration, Genie chat,
confirmation UI, OAuth flow or real payment was added.

**Fixes actually implemented.**

- `src/mcp/handler.ts` exports `MAX_MCP_REQUEST_BYTES = 64 * 1024` and passes
  `maxRequestBodySize` to `WebStandardStreamableHTTPServerTransport`, below
  the SDK default of 4 MiB. Malformed JSON returns HTTP 400, an oversized body
  returns HTTP 413, and both keep `Cache-Control: private, no-store` without
  echoing tokens or internals.
- `src/mcp/server.ts` exports `MAX_TOOL_INPUT_ELEMENTS = 100` and passes
  `maxToolInputElements` to `McpServer`, rejecting nested argument bombs
  before Zod parsing. Existing strict schemas limit string fields, allergens
  to 7, quantity to 1–100, search/restaurant page size to 1–10, offset to
  0–1000 and returned dishes to 10 per response.
- `test/mcp-fixture.ts` passes the injected catalogue into the in-memory cart
  and tracking stores so untrusted-catalogue tests exercise the same
  catalogue in every service. This changes test support only.
- No mandatory functional or security gap in commerce code required a change;
  the existing deterministic food-safety, budget/ETA, checkout and tracking
  rules were verified and reused.

**Verified protections.** Authentication is checked before private commerce
data: missing, malformed, invalid, expired, revoked and unsupported tokens
fail; personal (`pat_`) and evaluation (`eval_`) tokens work; web-session
tokens are rejected; foreign `Origin` returns 403; private responses carry
`Cache-Control: private, no-store` and `Vary: Authorization, Origin`. Every
operation derives the user only from the bearer token; identity, price,
allergen, diet, status and policy override fields are rejected by strict
Zod schemas. Unknown and foreign orders return the same `ORDER_NOT_FOUND`
text, and another account cannot read or change a cart, preview or order.

Saved-profile diet, Jain and declared-allergen rules are enforced in code
through discovery, cart, preview and placement; request-level filters can
only tighten them. Missing or unsupported allergen data fails closed.
Declared allergen filtering is not a guarantee against cross-contamination.
Profile edits, price changes, restaurant closure and cart changes after a
preview reject stale placement. Totals use integer paise with exact
two-decimal rupee strings; `under` excludes the exact amount and `upTo` includes
it; totals of exactly ₹2,000 need one approval and totals strictly above
₹2,000 need two distinct approvals. Preview never places an order. Rejected
placement creates no order, consumes no preview and leaves the cart
unchanged. Placement clears the cart transactionally. Tracking and
cancellation preserve ownership, lifecycle order, the `PLACED`/`ACCEPTED`
versus `PREPARING` cancellation cutoff and terminal cancelled/delivered
states. Reads and rejected cancellations may legitimately persist elapsed
simulator milestones; only an explicit eligible cancellation creates the
single `CANCELLED` event.

**Temporary budget and ETA limitation.** Saved profile limits are always
enforced. Temporary limits passed to `add_to_cart` are stored on the cart
draft (`maxPaise`, `maxMinutes`, `requestedDiet`, `excludedAllergens`) and
can only tighten the saved profile, so later `view_cart`, `preview_order` and
`place_order` enforce them. Temporary filters passed only to
`search_restaurants` or `get_menu` are discovery-only; they are not saved to
the profile. A search result alone does not prove a future cart fits a
temporary request limit. The assistant (and later Genie chat) must pass the
user's temporary budget, ETA, diet and allergen filters to `add_to_cart` as
well. No new persistence architecture was added for this; this limitation is
recorded for the Genie chat flow.

**Error contract decision.** Expected commerce failures remain `isError: true`
with `Error [CODE]: reason` text and no `structuredContent`; unexpected
failures use safe generic error codes and text. A probe against SDK 1.32.3
shows its client validates any `structuredContent` even when `isError` is
true, so adding a structured error object would fail the strict success
output schemas. Genie must read the `Error [CODE]:` prefix from the text.
SDK input-validation failures return the SDK validation message rather than
`Error [CODE]`. Stack traces, database strings, SQL, filesystem paths, raw
tokens, passwords and other users' data are never returned.

**Untrusted catalogue and prompt-injection boundary.** Catalogue ingestion
copies only structured fields and drops restaurant descriptions; malicious
instruction strings in restaurant or dish names remain data in bounded tool
outputs. Tests show they cannot trigger actions, override commerce rules or
reveal tokens, and no catalogue text is evaluated as code. Because MCP tool
results will reach an external LLM in Genie chat, complete prompt-injection
resistance cannot be claimed before that chat exists; Day 4 must treat every
tool result as untrusted data.

**Human consent limitation.** `approved: true`, the preview confirmation ID
and `secondApprovalId` are caller declarations validated by the backend, not
independent proof that a human saw the preview or consented. The backend
protocol is preserved; before Genie chat calls `place_order`, the application
must display the preview and obtain explicit user approval bound to that
account, preview and session. This gate is not implemented in Phase 3.7.

**Dependency advisory.** `npm audit --omit=dev` exits 1 with two high entries
from `GHSA-f763-mv98-7rv9` (`mysql2 <= 3.24.6`) through
`twiggy-genie -> @prisma/client@7.10.1 -> prisma@7.10.1 -> mysql2@3.24.4`.
The application uses Neon PostgreSQL and does not use `mysql2` at runtime;
`mysql2` is present through the Prisma CLI/config path. Latest `mysql2` is
3.27.0, but `npm audit fix --force` would install breaking `prisma@8.0.1`.
No dependency change was made; the advisory remains unresolved and the
project is not described as having zero vulnerabilities.

**Automated and runtime evidence.** `test/mcp-e2e.test.ts` adds 11 tests:
A lifecycle, B cancellation, C food-safety bypass attempts and profile edits,
D budget/ETA boundaries and saved versus temporary limits, E approval, replay
and one order, F cross-account isolation, G malicious catalogue text, G2
ingestion drops descriptions, H shared REST/MCP state, I error contract and
SDK probe, and J request body, input element and string limits. They use the
existing SDK-client fixture with the real pure rules and do not mock away
commerce or authorization logic. A local runtime check against the
development `.env` database (`ep-dark-leaf-birkh0kn`/`neondb`, never the
release target) used a fresh isolated development server on
`127.0.0.1:59041` and two fresh evaluation accounts because an unrelated
development server already held port 59031. It verified exactly eight tools,
shared REST/MCP cart state, preview creating no order, invalid approval
rejection, simulated placement, same-key replay creating one order, shared
tracking and cart clearing, eligible cancellation with one event through
repeat and REST, cross-account rejection with matching `ORDER_NOT_FOUND`,
spoofed `userId` rejection, malformed JSON 400, foreign Origin 403, missing
auth 401 with `WWW-Authenticate: Bearer`, 70 KiB body 413, private no-store
headers and no token echo. Raw tokens and preview IDs were never printed; the
temporary script and isolated server copy were deleted and only that
verification server was stopped. The check created two evaluation accounts
and one simulated cancelled order in the development database. MCP Inspector,
production MCP deployment verification, human review and Genie chat remain
pending.

#### Requirements-to-tests coverage (Phase 3.7)

Status terms: **Implemented**, **Offline tested**, **Locally verified**,
**Production verified** and **Pending**. Local runtime means the Phase 3.7
development-database check; production MCP verification has not happened.

| Requirement | Required behavior | Implementation | Tests | Offline | Local runtime | Production | Remaining gaps |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M1 Auth and profile | Sign up/log in, saved address, diet, allergens, budget; one owner per cart/order | `src/auth/*`, `src/commerce/preferences.ts`, `src/app/api/*`, `src/mcp/auth.ts` | `test/account.test.ts`, `test/profile.test.ts`, `test/mcp-protocol.test.ts`, `test/mcp-e2e.test.ts` | Implemented; offline tested | Locally verified for MCP ownership and cross-account rejection | REST/auth verified earlier; MCP pending | Production MCP verification pending |
| M2 Commerce API | Filters, menus, carts, prep + travel ETA, lifecycle, closed restaurants | `src/commerce/*`, `src/lib/*`, `src/app/api/*` | `test/restaurants.test.ts`, `test/restaurants-service.test.ts`, `test/cart.test.ts`, `test/checkout.test.ts`, `test/orders.test.ts`, `test/mcp-e2e.test.ts` | Implemented; offline tested | Locally verified for search/menu/cart/preview/track/cancel | REST verified earlier; MCP pending | Production MCP verification pending |
| M3 MCP server | Eight named tools, typed schemas, per-user auth, valid unexpired confirmation ID | `src/mcp/*`, `src/app/mcp/route.ts` | `test/mcp-protocol.test.ts`, `test/mcp-tools.test.ts`, `test/mcp-cart-tools.test.ts`, `test/mcp-checkout-tools.test.ts`, `test/mcp-order-tools.test.ts`, `test/mcp-e2e.test.ts` | Implemented; offline tested | Locally verified for tool list, auth rejection, lifecycle, replay, limits | Pending | Real external client demo (MCP Inspector/Claude/Cursor) and live deployment pending |
| M4 Genie chat | Natural-language multi-turn ordering, clarification, visible preview and explicit approval | Not implemented | None | Pending | Pending | Pending | Whole Genie chat flow, LLM provider, streaming, confirmation UI remain future work |
| M5 Code guardrails | Diet/allergen rules in code, ₹2,000 approval, ignore catalogue instructions | `src/commerce/food.ts`, `quote.ts`, `cart.ts`, `checkout.ts`, `catalogue.ts`, `src/mcp/tools.ts` | `test/food.test.ts`, `test/search.test.ts`, `test/checkout.test.ts`, `test/mcp-checkout-tools.test.ts`, `test/mcp-e2e.test.ts` | Implemented; offline tested | Partial: approval rejection, budget limits and isolation verified at runtime; bypass/injection suites offline only | Pending | Genie must pass temporary constraints to `add_to_cart`; application approval gate and untrusted tool-output handling required before chat |
| M6 Evals | At least 25 supplied intents end to end with honest metrics | `src/evaluation/*.ts`, `scripts/eval.ts`, `test/evaluation.test.ts` | `test/evaluation.test.ts` | Runner implemented; offline tests pass; live run pending hosted `/api/chat` | Pending | Pending | 40 supplied intents; deterministic selection; dry-run writes artifacts; live run needs hosted chat/MCP and quota |

Additional Phase 3.7 cross-cutting checks: error contract (text-only, SDK
probe), request/resource limits (64 KiB body, 100 input elements, Zod bounds),
dependency advisory status, and untrusted catalogue handling are implemented
and offline tested; the runtime check covered the request limits. No
in-memory or distributed rate limiter was added or claimed; deployment-level
rate limiting remains a Vercel/platform concern to verify in Phase 3.8.

### Live MCP deployment and smoke verification (Phase 3.8)

Phase 3.8 verifies the already deployed remote MCP endpoint and adds a
reusable verification script. No tool name, schema, commerce rule, migration,
UI, OAuth flow, LLM provider or Genie chat was added.

**Files changed**

- `scripts/mcp-smoke.ts` — reusable Node 24 smoke check using the installed
  `@modelcontextprotocol/sdk` client with `StreamableHTTPClientTransport`.
  Supports `BASE_URL`, optional `MCP_SMOKE_TOKEN`, optional
  `MCP_SMOKE_TIMEOUT_MS`, deterministic checks, safe error text, credential
  redaction, nonzero exit on failure and `finally` client cleanup. Default
  mode is non-ordering; `--full-lifecycle` is the explicit opt-in for
  simulated cart, preview, order and cancellation steps.
- `test/mcp-smoke.test.ts` — 11 focused tests for argument/base-URL/timeout
  validation, exact tool-list checks, redaction, default non-ordering mode,
  supplied-token flow, full lifecycle opt-in, failure exit behavior, client
  cleanup and safe failed requests. They use a mocked transport/fetch and do
  not depend on live Vercel or any external network.
- `package.json` — adds `npm run mcp:smoke`.
- `.env.example` — documents `MCP_SMOKE_TOKEN` and `MCP_SMOKE_TIMEOUT_MS`
  without values.
- `README.md`, `ARCHITECTURE.md`, `docs/AI_LOG.md` — deployment findings,
  commands, verification evidence, limitations, advisory status and Phase 4
  handover.

**Commands**

Local verification (run the app first; `BASE_URL` must be a local HTTP origin
or an HTTPS origin):

```powershell
$env:BASE_URL = 'http://127.0.0.1:3000'
npm run mcp:smoke
```

Live non-ordering verification:

```powershell
$env:BASE_URL = 'https://twiggy-genie-ebon.vercel.app'
$env:MCP_SMOKE_TIMEOUT_MS = '20000'
npm run mcp:smoke
```

Full simulated lifecycle (explicit opt-in; this **creates one evaluation
account, one simulated order and possibly one cancellation** in the target
database):

```powershell
$env:BASE_URL = 'https://twiggy-genie-ebon.vercel.app'
npm run mcp:smoke -- --full-lifecycle
```

Do not run the full lifecycle against the live database without explicit
authorization for simulated test mutations. No real food order or payment is
created. If the production simulation speed closes the cancellation window
before the cancel step, the script reports the actual result instead of
changing production settings. A supplied bearer token can be used instead of
minting an evaluation account:

```powershell
$env:MCP_SMOKE_TOKEN = '<pat_ or eval_ token>'
npm run mcp:smoke
```

The script never prints bearer tokens, preview confirmation IDs, order IDs or
database credentials. Minting an evaluation token creates a database user
even in the default non-ordering mode.

**Deployment readiness findings**

- `package.json` requires Node.js `^24.7.0`; local checks used Node 24.24.0.
  The live Vercel deployment served responses on 24 Dec 2026.
- `src/app/mcp/route.ts` sets `runtime = "nodejs"` and
  `dynamic = "force-dynamic"`; it is a stateless Streamable HTTP handler in
  production build output (`ƒ /mcp`).
- `postinstall` runs `prisma generate`; the live endpoint reads Neon through
  the pooled `DATABASE_URL` only at request time. No raw catalogue files are
  needed by the deployed app.
- The MCP handler is stateless (`sessionIdGenerator: undefined`,
  `enableJsonResponse: true`) and uses a fresh server/transport per request,
  with `Cache-Control: private, no-store` and `Vary: Authorization, Origin`.
- No LLM key is needed for `/mcp`; local `.env` key names are `DATABASE_URL`,
  `DIRECT_URL`, `ORDER_SIMULATION_SPEED`, `LLM_API_KEY` and `LLM_MODEL`
  (values not printed). Vercel project settings, environment values and build
  logs were not available from this environment without Vercel credentials;
  those remain a manual deployment check.
- GitHub's commit status API reports a successful Vercel deployment
  (`Deployment has completed`) for revision `cc4e8a7` at
  2026-12-24T16:01:00Z. Live boundary checks match the Phase 3.7 limits.

**Actual live verification (24 Dec 2026)**

`BASE_URL=https://twiggy-genie-ebon.vercel.app npm run mcp:smoke` exited 0
with these passes: missing auth 401 with `WWW-Authenticate: Bearer` and private
no-store headers; invalid token 401; unsupported bearer token type 401;
foreign Origin 403; authenticated
GET/PUT/DELETE 405 with `Allow: POST`; malformed JSON 400 with JSON-RPC
`-32700`; 70 KiB request 413; SDK `initialize`; `tools/list` with exactly eight
tools and input/output schemas; strict-schema rejection of spoofed `userId`;
100-element tool-input rejection; overlong `restaurantId` rejection;
`search_restaurants` returning eligible Pune dishes for the saved evaluation
profile; and `get_menu` returning the eligible menu for the searched
restaurant. Boundary responses were checked for raw token echo. No token or
confirmation ID was printed. The live non-ordering
run minted one fresh evaluation account in the production database and left
carts, previews and orders untouched.

**Local verification (24 Dec 2026)**

After `npm run build`, the production server was started on
`127.0.0.1:59047`, `BASE_URL=http://127.0.0.1:59047 npm run mcp:smoke` exited
0 with the same checks, and only that server was stopped. It minted one fresh
evaluation account in the development database and left carts, previews and
orders untouched.

**Pending verification**

- Full simulated lifecycle on the live database: not run; explicit user
  authorization for simulated test mutations has not been provided. Offline
  tests cover the mode with a mocked transport; the exact command is above.
- MCP Inspector interactive demonstration: not launched in this environment;
  manual PowerShell and UI steps are above.
- External AI assistant connection: not tested; no assistant has connected.
  Clients that require OAuth instead of a static bearer header have a
  compatibility gap.
- Vercel dashboard rate limiting/abuse controls and environment values: not
  inspected here. No distributed rate limiter was added; the application's
  per-process throttling is not distributed. Vercel/platform protections are
  the remaining production rate-limit control, and the remaining risk should
  be reviewed in the dashboard.
- Human code review is not claimed.

**Requirements coverage (Phase 3.8)**

| Item | Status |
| --- | --- |
| M1 Auth and profile | Implemented and offline tested earlier; live MCP bearer boundary verified; live cross-account cart/order isolation not rerun in Phase 3.8 |
| M2 Commerce API | Implemented and offline tested earlier; live MCP search and menu verified; live full order lifecycle pending authorization |
| M3 MCP server | Implemented; live non-ordering verification passed for eight tools, schemas, auth, 64 KiB/100-element limits; interactive Inspector/external client pending |
| M4 Genie chat | Not implemented; handover in `ARCHITECTURE.md` |
| M5 Code guardrails | Implemented and offline tested; live spoofed-field and schema limit checks passed; application approval gate pending with Genie |
| M6 Evals | Runner implemented; live end-to-end run pending hosted chat/MCP and approval |

**Dependency advisory.** `npm audit --omit=dev` still exits 1 with two high
entries for `GHSA-f763-mv98-7rv9` (`mysql2 <= 3.24.6`) through the Prisma CLI
dependency chain. `npm audit fix --force` was not run; it would install a
breaking `prisma@8.0.1`. The application runtime uses Neon PostgreSQL, not
`mysql2`. The advisory remains unresolved.

### LLM provider configuration and connectivity (Phase 4.1)

Phase 4.1 adds a server-side LLM provider foundation for the future Genie
chat. It does not add a chat API, chat UI, commerce tool execution, order
orchestration, conversation storage or new MCP tools.

- **Provider and model.** OpenRouter with its OpenAI-compatible chat
  completions API (`https://openrouter.ai/api/v1`). The selected free model is
  `nvidia/nemotron-3.5-super-vl:free` (1,000,000-token catalogue context; the
  live `/api/v1/models` list showed `tools` and JSON output support, and
  streaming was verified live).
- **Why this model.** The account key is on the free tier: live
  `GET /api/v1/key` returned HTTP 200, `is_free_tier: true` and usage 0. The
  Free Models Router (`openrouter/free`) was inconsistent: a basic reply and
  a tool-result continuation returned `content: null`. The tested free model
  `recursive/flint-v1.1:free` passed basic and tool checks but failed the
  smoke multi-turn and streaming checks because reasoning tokens consumed the
  small token budget and returned null text. Two other tested free models
  (`z-ai/glm-5.3:free`, `google/gemma-4-31b-it:free`) returned HTTP 429 at
  test time. `nvidia/nemotron-3.5-super-vl:free` then passed every smoke check
  A–G. No paid model, credit purchase or billing change was used.
- **Free-tier limits (OpenRouter documentation, 24 Dec 2026).** With fewer
  than 10 credits purchased all time: 20 requests per minute and 50 requests
  per day across free models, reset each UTC day. Failed attempts count
  toward the daily cap. At least 10 credits purchased raises the daily cap to
  1,000; the per-minute cap stays 20. Free-model availability can change. A
  429 is reported safely and is not retried automatically.
- **Environment variables (server-side only).** `LLM_PROVIDER`
  (`openrouter`), `LLM_BASE_URL` (`https://openrouter.ai/api/v1`; defaulted
  for openrouter when empty), `LLM_API_KEY` (local `.env` only) and
  `LLM_MODEL` (`nvidia/nemotron-3.5-super-vl:free`). Never use the
  `NEXT_PUBLIC_` prefix for LLM settings. Configuration is validated lazily
  when an LLM call runs; the MCP, search, cart and order endpoints do not
  require an LLM key.
- **Setup.** Put the four values in the local `.env` (ignored by Git). Keep
  the key private. Run `npm run llm:smoke` to check live connectivity.
- **Architecture.** `src/llm/config.ts` validates settings;
  `src/llm/errors.ts` defines safe error codes; `src/llm/provider.ts` holds
  neutral message and tool types, MCP JSON Schema tool conversion,
  OpenAI-compatible request construction, non-streaming and SSE streaming
  calls, timeout/AbortSignal handling, response parsing and safe errors. It
  uses native `fetch`, existing Zod and no new dependency.
- **Message and tool compatibility.** Supports system, user, assistant (with
  tool calls) and tool-result messages. Assistant tool-call arguments
  serialize back to JSON strings, and tool results keep their `tool_call_id`.
  All eight real MCP input schemas convert to OpenAI function tools with name,
  description and JSON Schema parameters unchanged (checked offline with
  `z.toJSONSchema`).
- **Live verification (24 Dec 2026, `npm run llm:smoke`, exit 0).** Uses only
  the synthetic tool `lookup_demo_delivery` and synthetic text. No MCP
  commerce call, bearer token, preview ID, private profile data or database
  credential was sent to the provider. A: connected; response model
  `nvidia/nemotron-3.5-super-vl:free`. B: non-empty basic reply. C: native
  tool call with the expected name and non-empty identifier. D: arguments
  parsed as valid JSON with `kitchenId: "K-101"` and `minutes: 25`. F:
  tool-result continuation returned a final assistant reply. E: multi-turn
  conversation retained synthetic code `TIGER-42`. G: streaming returned text
  deltas and a final completion.
- **Error handling.** Safe codes cover missing/invalid configuration,
  unsupported provider, HTTP 401/403/402/429, unsupported model (404 or 400
  model error), provider 5xx, network failure, timeout, cancellation
  (`AbortSignal`), malformed JSON/response, invalid tool-call JSON and empty
  streams. Messages never include the API key, request body or raw provider
  text. There are no automatic retries and no paid model fallback.
- **Security boundary for future Genie work.** The LLM is never an
  authorization or commerce authority. Future chat must still enforce saved
  diet and allergen rules, temporary budget and ETA constraints, explicit
  application-controlled approval, preview ownership and cart-version
  binding, two approvals above INR 2,000, explicit cancellation confirmation,
  untrusted tool-result handling and server-side token protection. None of
  that ordering orchestration is implemented in Phase 4.1.
- **Phase 4.2 handover.** Build the request-scoped Genie chat route on
  `chatCompletion`/`streamChatCompletion` and lazy `resolveLlmConfig`. Convert
  the eight MCP `tools/list` definitions with `mcpToolToOpenAiTool`. Pass only
  the verified owner credential to the request-scoped MCP client, never to
  the LLM. Treat tool output as untrusted, keep the approval gate in code, cap
  tool steps and message sizes, and map tool error codes safely. No chat
  persistence or UI exists yet.
- **Offline tests.** `test/llm-provider.test.ts` and
  `test/llm-smoke.test.ts` use mocked provider responses; `npm test` never
  calls the live provider.

### Authenticated Genie chat backend (Phase 4.2)

Phase 4.2 adds an authenticated `POST /api/chat` foundation that connects
the existing LLM provider to the real MCP server on behalf of the logged-in
website user. It does not add a chat UI, conversation persistence,
streaming chat, cart mutation orchestration, order placement or cancellation.

- **Authentication and delegation.** The website session is authenticated
  first. A short-lived, owner-bound personal (`pat_`) MCP credential is minted
  server-side for that identity (60 second lifetime), used as the Bearer token
  for the request-scoped MCP client, and revoked in a `finally` block. No
  caller-supplied userId, accountId, saved profile or MCP credential is
  accepted. The public MCP endpoint still rejects web-session (`web_`)
  credentials.
- **MCP client.** `src/mcp/client.ts` uses the official SDK `Client` and
  `StreamableHTTPClientTransport` with a trusted server-configured endpoint
  (`MCP_SERVER_URL`), Bearer authentication, initialization, tool discovery,
  typed tool definitions, tool invocation, timeout, safe errors and cleanup.
- **Trusted endpoint.** `MCP_SERVER_URL` is server-side only and validated
  (HTTPS or localhost HTTP, no credentials/query/fragment, `/mcp` path).
  Arbitrary endpoint URLs from browsers or LLM output are never accepted.
- **Tool discovery and allowlist.** All eight tools are discovered and
  validated. Only `search_restaurants`, `get_menu` and `view_cart` are exposed
  to the model and executable in this phase. Mutations are blocked in code,
  not only by prompt.
- **Read-only loop.** At most 2 LLM calls and 3 tool calls per request, with
  bounded message and tool-result sizes. Tool results are treated as untrusted
  data and MCP errors are reported as `Error [CODE]: reason`.
- **Resource limits.** Process-local rate limiting (20 requests/minute/user),
  a 2,000-character message cap, 4,000-byte tool-result cap and a 2-concurrent
  request guard. LLM and MCP calls have timeouts.
- **Error handling.** Safe machine-readable codes for unauthenticated,
  invalid input, origin, rate limit, LLM config/auth/rate-limit/timeout,
  MCP config/connection/discovery and step limits. No credentials or internal
  paths are leaked.
- **Offline tests.** `test/chat.test.ts` and `test/mcp-client.test.ts` use
  mocked provider and MCP clients; `npm test` never calls OpenRouter or the
  live app.
- **Local runtime.** Verified on 24 Dec 2026 with a registered test account:
  `POST /api/chat` returned a final assistant reply after a real
  `search_restaurants` MCP call; no cart or order mutation occurred and no
  token was exposed.
- **Phase 4.3 handover.** Add controlled cart mutations and approval-gated
  operations, conversation persistence, streaming chat responses and visible
  tool-call UI. Keep the code-level allowlist and approval gates.

### Current status and remaining tools

Phase 3.1 completes the stateless Streamable HTTP foundation and Bearer auth.
Phase 3.2 adds the saved-profile-aware `findRestaurants` and `findMenu`
services. Phase 3.3 registers `search_restaurants` and `get_menu` with typed
schemas. Phase 3.4 registers `add_to_cart` and `view_cart` on the same
request-scoped server and shared cart service. Phase 3.5 registers
`preview_order` and `place_order` on the same server and shared checkout
service; REST and MCP share persisted previews, orders and carts. Phase 3.6
registers `track_order` and `cancel_order` on the same server and shared
order-tracking service, so `tools/list` exposes exactly the eight mandatory
tools. Phase 3.7 audits and hardens the eight-tool flow with cross-tool
tests, a 64 KiB request body cap, a 100-element tool-input cap and documented
security/consent/constraint limits. Phase 3.8 verifies the deployed revision
with non-ordering live smoke checks and adds reusable local/live verification
commands. Phase 4.1 adds the lazy, server-side LLM provider foundation and a
live synthetic connectivity/tool-calling smoke check for OpenRouter's free
`nvidia/nemotron-3.5-super-vl:free` model. Phase 4.2 adds the authenticated
`POST /api/chat` foundation with request-scoped MCP delegation and a
read-only tool loop. Remaining work is full Genie chat orchestration,
confirmation UI and the evaluation against the supplied intents, plus manual
live full-lifecycle execution, MCP Inspector interactive verification and
external client testing. Human review is pending.

The two demo accounts require an explicit seed on each target database.
See [the design](ARCHITECTURE.md) for assumptions.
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
- 22 Dec 2026 — Codex replaced the small count badge with a plain-language
  summary and added a button to reveal 12 more dishes. All 68 unit/API
  tests, 27 catalogue checks, typecheck, lint and build passed locally.
  Chromium with disposable PostgreSQL showed 285, 46 and 18 matches at
  60, 25 and 20 minutes. Expanding and sorting made no extra search request.
  The checks included phone widths of 320 and 390 px, reset, sign-out,
  one match and no matches. Windows and live UI verification remain pending.
- 22 Dec 2026 — Codex implemented the cart API, the drawer and the local
  verification script. The 77 unit/API and 27 catalogue checks passed,
  along with lint, typecheck and the production build.
  Disposable PostgreSQL and Chromium checks covered concurrent adds, owner
  isolation, rollback, reload and phone layouts.
- 23 Dec 2026 — Saksham applied the fourth migration to development Neon.
  On Windows, all 104 tests, lint, typecheck and the build passed. He ran
  the cart verification script against the local app and confirmed that
  two signed-in accounts kept separate carts after reload. Public deployment
  and live verification are pending.
- 23 Dec 2026 — Codex added order review, single-use confirmations and
  retry protection. All 86 unit/API and 27 data checks passed locally
  along with lint, typecheck and build. With disposable PostgreSQL, the
  running app rejected stale terms and expired approvals. Chromium verified
  the second approval and recovery from a lost response.
- 23 Dec 2026 — Saksham applied the fifth migration on development Neon.
  On Windows all 113 tests, typecheck, lint, the build and the checkout
  script passed. He placed two simulated orders in the browser. The ₹272
  order recorded one approval and the ₹2,176 order recorded two. Both
  previews were consumed. No preview ID appeared on multiple orders.
  Public deployment and verification are pending.
- 23 Dec 2026 — Codex added order history, delivery progress and cancellation.
  All 95 unit/API and 27 catalogue checks, lint, typecheck and build passed.
  Local PostgreSQL and Chromium checks covered concurrent cancellation,
  isolation, restart, pagination and mobile updates through delivery.
  Windows and development Neon verification are pending for this step.
- 23 Dec 2026 — Saksham applied migration six on development Neon.
  On Windows, 95 unit/API and 27 data tests, lint, typecheck and build
  passed. Both database connections and all 3,000 catalogue records
  verified. The local order script passed, including concurrent cancellation
  and owner isolation. In the browser a ₹272 Dal Makhani order progressed
  through all five stages in 90 seconds at 10×. Saksham confirmed that
  two accounts showed separate order histories.
- 23 Dec 2026 — Codex added the release database command. The 98 unit/API
  tests, 27 data tests, typecheck, lint and build passed. A disposable
  PostgreSQL rehearsal checked migration, a repeated seed and rollback
  on an unexpected row.
- 23 Dec 2026 — On Windows, Saksham ran all 125 tests, typecheck and lint
  successfully. He applied all six migrations to production Neon and
  verified the catalogue import. SQL showed 120 restaurants across six
  cities (111 open, nine closed), 3,000 dishes, two users, two profiles
  and zero orders. Vercel deployment and live checks are pending.
- 23 Dec 2026 — Codex narrowed the Node range to 24.x starting at 24.7.0.
  On 24.24.0, Prisma generation and the local production build passed
  without database credentials or raw menu files. The 125 tests, typecheck
  and lint passed. Hosted verification is pending.
- 23 Dec 2026 — Codex added a deployment check with optional simulated
  checkout. Public guest search returned four matches at 30 minutes and
  one at 25. Both automated checkout runs used isolated local PostgreSQL.
- 23 Dec 2026 — Saksham ran both checks against Vercel and checked the
  result in production Neon. Codex updated the status and checklist from
  his terminal and SQL output. No preview was linked to multiple orders.
  Saksham also confirmed separate browser sign-ins and repeated the
  search and session checks without creating a second order.
- 23 Dec 2026 — Antigravity implemented Phase 3.1: installed
  `@modelcontextprotocol/sdk@1.32.3` and added the stateless Streamable HTTP
  `/mcp` foundation (`src/app/mcp/route.ts`, `src/mcp/auth.ts`,
  `src/mcp/server.ts`, `src/mcp/handler.ts`), 14 MCP auth/protocol tests,
  and updated documentation. All 114 unit/API tests, 27 data checks,
  typecheck, lint and the production build passed locally. Live deployment,
  MCP Inspector testing and the eight Phase 3.2 commerce tools remain pending.
- 23 Dec 2026 — Freebuff implemented Phase 3.2: added the saved-profile-aware
  restaurant search and menu services (`src/commerce/restaurants.ts`,
  `src/lib/restaurants.ts`), a single-restaurant catalogue read and shared
  delivery-minutes helper, plus 21 offline tests. All 135 unit/API tests, 27
  data tests, typecheck, lint and the production build passed locally.
  `npm audit --omit=dev` still reports two high entries from one `mysql2`
  advisory through the Prisma CLI; no dependency upgrade was made. No MCP
  tool registration, local server check, live deployment or human review has
  happened yet.
- 23 Dec 2026 — Freebuff implemented Phase 3.3: added direct `zod@4.6.7`
  dependency and registered the read-only `search_restaurants` and `get_menu`
  tools on the request-scoped MCP server (`src/mcp/tools.ts`,
  `src/mcp/server.ts`, `src/mcp/handler.ts`, `src/app/mcp/route.ts`). The
  tools use strict Zod schemas, the authenticated profile, exact rupee output
  strings, a 10-dish response cap and explicit pagination. Updated protocol
  and auth tests and added `test/mcp-tools.test.ts`. All 146 unit/API tests,
  27 data tests, typecheck, lint and the production build passed locally.
  A local runtime check against the development database verified both tools
  on `127.0.0.1:3000`. MCP Inspector, live deployment, the remaining six tools
  and human review are pending.
- 23 Dec 2026 — Freebuff implemented Phase 3.4: registered `add_to_cart` and
  `view_cart` on the request-scoped MCP server with strict Zod schemas and
  shared cart output schema, passed the authenticated `Identity` ID into the
  injected `runCart` service and added 12 MCP cart tests. All 158 unit/API
  tests, 27 data tests, typecheck, lint, production build and `git diff
  --check` passed locally. A local runtime check against the development
  database verified four tools, an empty cart, adding D2101 at ₹272.00,
  matching MCP and REST carts, and an unchanged cart after a rejected add.
  `npm audit --omit=dev` still reports the known `mysql2` advisory. MCP
  Inspector, live deployment, the remaining four tools and human review are
  pending.
- 23 Dec 2026 — Freebuff implemented Phase 3.5: registered `preview_order` and
  `place_order` on the request-scoped MCP server with strict Zod input/output
  schemas, reused the existing `runCheckout` service and shared
  `OrderPreview`/`Order` tables, and added 12 SDK-client checkout tests using
  the real pure confirmation, idempotency and commerce rules with a
  controlled clock. All 170 unit/API tests, 27 data tests, typecheck, lint,
  production build and `git diff --check` passed locally. A local runtime check
  against the development database verified exactly six tools, preview total
  matching the cart, rejection without explicit approval and no order created,
  simulated placement, same-key retry returning the same single order, REST
  order read matching MCP on shared fields, and an empty cart in both
  interfaces. `npm audit --omit=dev` still reports the known `mysql2` advisory.
  MCP Inspector, live deployment, human review and the remaining two tools
  (`track_order`, `cancel_order`) are pending.
- 23 Dec 2026 — Freebuff implemented Phase 3.6: registered `track_order` and
  `cancel_order` on the request-scoped MCP server with strict Zod schemas,
  reused the existing `runTracking` service and shared `Order` table, added
  `restaurantId` to the shared tracked-order view, and added 10 SDK-client
  order tests using the real pure simulator with a controlled clock. All 180
  unit/API tests, 27 data tests, typecheck, lint, production build and
  `git diff --check` passed locally. A local runtime check against the
  development database verified exactly eight tools, an order placed through
  MCP and tracked through both MCP and REST, cancellation through MCP and REST,
  repeated cancellation with one `CANCELLED` timeline event and an unchanged
  empty cart. `npm audit --omit=dev` still reports the known `mysql2` advisory.
  MCP Inspector, live deployment, human review and Phases 3.7–3.8 are pending.
- 24 Dec 2026 — Freebuff implemented Phase 3.7: audited all eight MCP tools,
  added 11 cross-tool tests in `test/mcp-e2e.test.ts`, capped MCP request
  bodies at 64 KiB and tool input elements at 100, and documented the
  text-only error contract, temporary budget/ETA handling, consent limit,
  prompt-injection trust boundary, `mysql2`/Prisma advisory and
  requirements-to-tests coverage. No tool name, schema, commerce rule or
  migration changed. All 191 unit/API tests, 27 data tests, typecheck, lint,
  production build and `git diff --check` passed locally; `npm audit
  --omit=dev` still exits 1 with the known advisory. A development-database
  runtime check verified exactly eight tools, shared REST/MCP cart and order
  state, invalid approval rejection, one-order replay, eligible cancellation
  and safe malformed-request handling. MCP Inspector, production MCP
  verification, human review and Genie chat remain pending.
- 24 Dec 2026 — Freebuff implemented Phase 3.8: added the reusable MCP
  smoke script and `npm run mcp:smoke` command, verified non-ordering auth,
  boundary limits, exact eight tools, schemas, search and menu on the live
  Vercel endpoint and on a local production build, and documented deployment
  findings, Inspector steps, the OAuth compatibility gap, remaining risks and
  the Phase 4 handover. All 202 unit/API tests, 27 data tests, typecheck, lint,
  production build and `git diff --check` passed locally; `npm audit
  --omit=dev` still exits 1 with the known advisory. Full lifecycle against
  the live database, interactive Inspector verification, an external AI
  client connection, human review and Genie chat remain pending.
- 24 Dec 2026 — Freebuff implemented Phase 4.1: added the lazy server-side
  OpenRouter LLM provider foundation (`src/llm/config.ts`,
  `src/llm/errors.ts`, `src/llm/provider.ts`), the synthetic live
  connectivity/tool-calling script `scripts/llm-smoke.ts` and
  `npm run llm:smoke`, 17 offline provider/script tests, and updated
  `.env.example`, README, architecture and AI log. `nvidia/nemotron-3.5-super-vl:free`
  passed live connectivity, basic reply, native tool calling, valid JSON
  arguments, multi-turn recall, tool-result continuation and streaming. All
  219 unit/API tests, 27 data tests, typecheck, lint, production build and
  `git diff --check` passed locally; `npm audit --omit=dev` still exits 1 with
  the known advisory. No Genie chat, commerce execution, commit or deploy was
  performed; human review and Phase 4.2 remain pending.
- 25 Dec 2026 — Antigravity ran Phase 4.8 (Stage A & Stage B) deployment
  readiness and live verification on `https://twiggy-genie-ebon.vercel.app`
  (`3a9bfc4`, after adding explicit `maxDuration` exports in `src/app/api/chat/route.ts`,
  `src/app/api/chat/approve/route.ts`, `src/app/api/chat/cancel/route.ts` and
  `src/app/mcp/route.ts`). Production Neon `ep-old-block-bie1ysgu/neondb`
  passed connectivity with all 8 migrations applied. Non-ordering `smoke.ts`,
  `npm run mcp:smoke`, official `@modelcontextprotocol/inspector --cli`
  (`tools/list --strict` and `search_restaurants`), `pat_` bearer `/mcp`
  access, and a full Part C high-value `> ₹2,000` MCP double-approval,
  tracking and cancellation flow (`D2110`, `₹2,046.00`, `PLACED → ACCEPTED → CANCELLED`
  at `10×` speed, idempotent replays) all passed live. `POST /api/chat` on
  production failed pre-LLM with HTTP `502 MCP_CONNECTION_FAILED` (confirming a
  Vercel `MCP_SERVER_URL` / server-to-`/mcp` connectivity defect; 0 OpenRouter
  requests consumed). Live 1280px/800px/390px Chrome browser checks were blocked
  by missing `DevToolsActivePort`, and `npm run eval` (Phase 5) remains pending.

## Controlled Genie tool orchestration (Phase 4.4)

Freebuff implemented Phase 4.4. `POST /api/chat` now permits exactly six MCP tools: `search_restaurants`, `get_menu`, `view_cart`, `add_to_cart`, `preview_order` and `track_order`. `place_order` and `cancel_order` are not exposed to the model and are rejected in code before any MCP transport call.

- **Cart mutation authorization.** `add_to_cart` runs only when the current user message explicitly asks to add a dish and includes a clear quantity or an active quantity. The server resolves the dish against real search/menu results. It asks for clarification for an unknown or ambiguous dish or a missing quantity. It allows at most one add attempt per turn, so a repeated model call cannot silently add the same item twice.
- **Constraint forwarding.** The server deterministically reads safe constraints from the user message, merges them through the Phase 4.3 validator, and forwards diet, excluded allergens, budget, strict `under` or inclusive `upTo` mode, maximum delivery time and quantity to the real MCP schema. Unsupported fields are stripped. Saved profile rules remain authoritative. The cart service can still reject a dish for diet, allergen, missing allergen data, mixed restaurant, closed restaurant, budget or ETA; the server never relaxes a constraint to make an item fit.
- **Cart consistency and retries.** Response `cart` data comes from the actual `add_to_cart` or `view_cart` result. An uncertain network outcome after `add_to_cart` is never retried; the server reconciles with `view_cart` instead. A failed add is not reported as a cart change.
- **Preview trust boundary.** `preview_order` runs only after an explicit preview, review or checkout request. It uses the current cart version, validates the real preview against active intent, cart items, total, ETA, confirmation count and budget, and marks a conflict as not ready for approval. The response returns a safe preview summary with no `confirmationId`, no private delivery address and no internal approval ID. Preview state remains in the existing `OrderPreview` table for a future secure approval phase.
- **Tracking.** `track_order` requires an order ID from the current message or recent user messages. It uses the existing owner check, returns the actual status, ETA, timeline, restaurant, items and total, and does not enable cancellation.
- **Bounded orchestration.** The loop allows at most four LLM calls, six tool steps and three tool calls per round. Tool results stay bounded to 4,000 bytes, the message cap stays 2,000 characters, and per-user concurrency and rate limits stay unchanged. A 55-second request deadline stays inside the 60-second delegated credential lifetime. Every MCP call checks the credential before use. The credential is revoked and the client closed in `finally`.
- **Empty-response handling.** A tool-call-only response with `content: null` is accepted. If a real tool succeeds but the final assistant text is null or empty (including reasoning-only output), the server returns a deterministic safe summary from validated tool data. If no successful tool result or assistant text exists, it returns `EMPTY_RESPONSE`. It never retries a mutation because the final LLM text was empty.
- **Internal events.** The response includes a minimal typed `events` array for Phase 4.5: `tool_started`, `tool_completed`, `tool_failed`, `assistant_completed`, `clarification_required` and `preview_ready`. Arguments and summaries are sanitized. No SSE or frontend rendering is added.
- **Offline and local checks.** `test/orchestration.test.ts` adds 21 tests using the real MCP server handler and real commerce services over an in-memory fixture. `scripts/verify-chat-phase44.ts` runs a mocked-LLM/real-MCP/development-database workflow and passed search constraints, persisted cart, safe preview with no order, and blocked placement/cancellation. Live OpenRouter verification was not run because the free-tier quota is exhausted. Tracking was checked in the offline fixture; no new order was created for local tracking.

Phase 4.5 builds on these events for streaming chat and visible tool execution; see the next section.

## Streaming Genie chat and visible tool events (Phase 4.5)

Freebuff implemented Phase 4.5 from baseline `a943b4b`. The authenticated chat endpoint now supports Server-Sent Events (SSE) while keeping the Phase 4.4 JSON response for existing clients. No Genie frontend, approval UI, order placement or cancellation was added.

- **Endpoint and content negotiation.** `POST /api/chat` keeps the same strict body: `{ "message": "...", "conversationId": "optional-id" }`. A client that sends `Accept: text/event-stream` receives an SSE stream. A client with no Accept header or with `Accept: application/json` receives the existing JSON response. Authentication, origin checks, rate limits, input validation, conversation ownership, LLM configuration, MCP setup and tool discovery run before the SSE headers are committed. Those failures return normal JSON HTTP errors.
- **SSE response.** The stream uses `Content-Type: text/event-stream; charset=utf-8` and `Cache-Control: private, no-store, no-transform`, with `Vary: Accept`. Each event is one frame: `event: <type>` then `data: <JSON>` then a blank line. JSON escaping handles Unicode and multiline text. No hop-by-hop headers such as `Connection` are set manually. Raw provider SSE is never forwarded to the browser.
- **Event schemas and lifecycle.** Every event has `executionId` and a monotonic `sequence`. Tool events also carry the model `callId` when available. A normal stream is `conversation_started`, zero or more tool and assistant events, `assistant_completed`, then exactly one terminal `done`. Tool events are `tool_started` (emitted before the real MCP call), `tool_completed` (only after a validated result) and `tool_failed`. Other events are `assistant_delta`, `cart_updated`, `preview_ready`, `clarification_required`, `error` and `done`. A stream that fails after headers sends one safe `error` event and closes without `done`. A client disconnect closes without assuming `done` was delivered.
- **Actual provider streaming.** Streaming rounds use `streamChatCompletion` from `src/llm/provider.ts`. The provider accumulates fragmented tool-call IDs, names and JSON arguments, and the handler executes only the complete validated call. Tool-call-only responses with null content are valid. Text from a round that makes tool calls is suppressed, so the browser never sees an unverified claim that a cart changed. The final answer streams as `assistant_delta` frames from the real provider text chunks after the final response is validated and persisted. Parsed JSON replies or deterministic fallbacks are emitted as bounded plain-text deltas, not fake timed token chunks. Hidden reasoning is never emitted.
- **Visible tool execution and safety.** The six-tool allowlist and blocked `place_order`/`cancel_order` policy are unchanged. `tool_started` is emitted only when an allowed tool is about to run; blocked, duplicate or clarification-only calls do not emit `tool_started`. One `add_to_cart` attempt runs per turn and mutations are never retried automatically. `cart_updated` carries only the safe cart summary: version, restaurant, items, quantities, total, budget, remaining budget, ETA and validation problem. `preview_ready` is emitted only for a valid preview that satisfies active constraints. No confirmation ID, private address, token, API key or internal approval ID is emitted or persisted.
- **Cancellation, cleanup and persistence.** The handler passes the request `AbortSignal` to provider and MCP calls, links stream cancellation to an internal controller, and preserves the 55-second request deadline inside the 60-second delegated credential lifetime. On disconnect or abort, provider requests, MCP clients, credentials and listeners are cleaned up. If a cart mutation already succeeded, the persisted cart stays authoritative and a best-effort optimistic conversation update records a safe summary; the mutation is never repeated. Normal turns store only the final user and assistant messages, not each delta, and keep optimistic version checking, the 20-message storage limit and the 12-message LLM history limit. Conversation conflicts after a mutation return an SSE `error` event with code `CONFLICT` and do not repeat the mutation.
- **Frontend consumption.** Use `fetch` with `method: "POST"`, `Accept: text/event-stream`, `Content-Type: application/json`, the existing session cookie or bearer header, and the same JSON body. Read the response with the reusable typed parser `readChatSse(response.body, signal)` from `src/chat/sse.ts` (or `createSseParser` for custom chunk handling). Native `EventSource` cannot send this authenticated POST request. Treat restaurant and dish names as plain text, handle `done` and `error` as terminal events, and use `AbortController` to cancel. Do not auto-reconnect by resubmitting the POST, because a reconnect must never repeat a cart mutation. The full chat UI and human approval UI remain for later phases.
- **Limits and Vercel runtime.** The existing four LLM calls, six tool steps, three tool calls per round, bounded tool results and 55-second deadline still apply. The route stays on the Node.js runtime with `dynamic = "force-dynamic"`. Streaming uses Web Streams in the Route Handler; Vercel Node functions support streamed responses, but the platform function timeout must remain longer than the 55-second internal deadline. No in-memory session or persistent stream is shared across invocations, and no extra LLM request is made for progress text.
- **Verification.** `test/streaming.test.ts` adds 18 offline tests with mocked provider streams and the real MCP handler/commerce fixture. They cover negotiation, pre-stream errors, headers and framing, parser chunking, live tool timing, fragmented text and tool arguments, blocked tools, duplicate adds, safe cart and preview events, empty-response fallback, reasoning redaction, provider 429/timeout, request deadline, malformed streams, limits, credential cleanup, conversation conflict and client disconnection. `scripts/verify-chat-phase45.ts` runs a mocked-LLM/real-MCP/development-database streamed workflow and passed search, live `tool_started`, safe `tool_completed`, progressive deltas, cart update, valid preview, blocked placement/cancellation, no order, terminal `done`, conversation persistence and a provider 429 failure scenario. Live OpenRouter streaming was not run, so no live model claim is made.
- **Phase 4.6 and 4.7 handover.** Phase 4.6 can build secure approval on the existing server-side `OrderPreview` state and the safe `preview_ready` event without exposing confirmation or approval identifiers to the model. Phase 4.7 can render the event stream, tool progress, safe cart updates and preview states with `readChatSse`, plain-text rendering and explicit handling of `error`, `done` and disconnect.

## Server-controlled approval, order placement and cancellation (Phase 4.6)

Freebuff implemented Phase 4.6 from commit `d6d5d17`. The working tree was clean and the baseline passed 281 unit/API and 27 catalogue tests. Approval is a separate authenticated application action, not a chat message or model output. The six-tool LLM allowlist is unchanged; model-generated `place_order` and `cancel_order` are still rejected before any MCP transport call, and a message such as "yes" cannot place or cancel an order. No full Genie frontend, UI redesign, real payment, real restaurant order, additional MCP tool, OAuth or paid API service was added.

### Approval state architecture

- **Durable binding.** The new `ChatApproval` Prisma model and migration `20261225090000_chat_approvals` bind each approval to the authenticated `User`, its `Conversation`, the exact `OrderPreview` (for order approval) or owned order ID (for cancellation), frozen snapshot (restaurant, items, quantities, total, ETA, cart version, expiry, required approvals), stage, expiry and server-only execution fields (`confirmationId`, stable `idempotencyKey`, `secondApprovalId`). The approval is never selected as the latest preview for an account.
- **Opaque reference is not authorization.** The browser receives `apr_` plus 43 base64url characters from 32 random bytes. Only the SHA-256 hash is stored in `referenceHash`; lookups require both the authenticated owner and the hash. Every use revalidates ownership, conversation association, stage, expiry and constraints. Foreign and missing references return the same safe 404 response.
- **Runtime store.** Production uses `src/approvals/prisma-store.ts`. An in-memory `ApprovalStore` exists only for offline tests; no process-local map is the production approval store on Vercel. The stable idempotency key is `chat-<approval UUID>` and is persisted with the approval row, so serverless retries reuse it.
- **Migration reason and tradeoffs.** The migration adds two enums, one `ChatApproval` table, a kind/field integrity check, indexes and owner/conversation/preview foreign keys. A separate table keeps approval stage and execution credentials server-side without changing the authoritative `OrderPreview` and checkout transaction rules. The tradeoff is additional sensitive execution fields and JSON snapshots stored server-side and a new row per approval; expired/stale rows are retained for safe replays and are not automatically pruned yet. The migration was applied only to the development Neon branch.
- **Preview handover.** `preview_ready.preview` now also carries `approvalReference`, `approvalStage` (`awaiting_approval`) and `requiredApprovals`, alongside the real preview restaurant, items, quantities, total, ETA, cart version and expiry. The browser may receive the opaque reference; model context receives only safe text and never the reference, raw `confirmationId`, `secondApprovalId`, idempotency key, delegated token or private delivery address. Event redaction also strips `apr_` tokens. The delivery address is available to the signed-in browser through the existing authenticated profile/order APIs, not through model context or SSE.

### Approval API contracts

| Method and path | Body | Purpose |
| --- | --- | --- |
| POST /api/chat/approve | `{"approvalReference":"apr_..."}` | First or single explicit order approval; also approves a cancellation request |
| POST /api/chat/approve | `{"approvalReference":"apr_...","confirmSecond":true}` | Separate explicit second approval for an order above INR 2000 |
| POST /api/chat/cancel | `{"conversationId":"<UUID>","orderId":"<UUID>"}` | Resolve an owned order through `track_order`, check `canCancel` and create a cancellation approval card; does not cancel |

Both endpoints require a valid website session cookie (Bearer authorization is rejected for these browser actions), a matching Origin, a strict JSON body, a valid owner-bound reference and bounded request size. Caller-supplied `userId`, account, saved profile, price/total, confirmation count, raw MCP `confirmationId`/`secondApprovalId`, idempotency key, MCP credentials and arbitrary endpoint URL are rejected as unknown or invalid fields. Per-user approval attempts have a 60-per-minute process-local backstop. Responses use `Cache-Control: private, no-store`, `Vary: Origin` and the typed `ApprovalResult` contract:

```json
{
  "state": "awaiting_approval | awaiting_second_approval | placed | cancellation_requested | cancelled | expired | stale | failed",
  "approval": { "approvalReference": "apr_...", "kind": "order | cancellation", "restaurant": {}, "items": [], "totalRupees": "0.00", "etaMinutes": 0, "cartVersion": null, "expiresAt": "...", "requiredApprovals": 1, "currentStage": "..." },
  "order": { "orderId": "...", "status": "PLACED", "totalRupees": "0.00", "etaMinutes": 0, "placedAt": "...", "replayed": false },
  "trackedOrder": null,
  "replayed": false,
  "error": null
}
```

HTTP statuses are 200 for placed/cancelled/replayed results, 202 for `awaiting_second_approval` and a repeated first approval, 400 for invalid input, 401 for an invalid session, 403 for a wrong origin, 404 for unavailable/foreign approvals or orders, 409 for stale/constraints/stage/premature/already-used/too-late rejection, 410 for expiry and 503 for unavailable or uncertain outcomes. Errors contain only safe codes and reasons, never raw internal exceptions or credentials.

### Single approval, high-value double approval and threshold

- **Single workflow.** For totals up to and including INR 2000 (`totalPaise <= 200000`), the user reviews the real preview and explicitly posts the approval action. The backend validates the session, origin, reference, conversation, expiry, constraints and cart consistency, then uses the official MCP client to call `place_order` with the server-held confirmation data and stable key. The existing MCP checkout service rechecks safety and cart state and creates the simulated order in its transaction, returns the authoritative receipt and clears the shared cart. No direct `Order` insert or manual cart clear is performed.
- **Double workflow.** For totals strictly above INR 2000 (`totalPaise > 200000`, including INR 2000.01), the first approval calls `place_order` without `secondApprovalId`. The real checkout returns `confirm_again` and a server-only `secondApprovalId`, which is stored in the approval row. The response is 202 `awaiting_second_approval` with no order. A later explicit action must send `confirmSecond: true`; that call uses the same confirmation ID, preview, stable idempotency key and stored `secondApprovalId` and returns the actual receipt.
- **Stage safety.** A sequential or concurrent duplicate of the first action (no `confirmSecond`) never acts as the second approval: it returns 202 with the same `awaiting_second_approval` state, `replayed: true`, no order and no MCP call once the stage is stored. A premature second action before the first approval is rejected with 409 `SECOND_APPROVAL_NOT_READY` without an MCP call. A single-approval order rejects `confirmSecond: true` with 409 `INVALID_APPROVAL_STAGE`, and a cancellation approval rejects `confirmSecond: true` the same way. Exactly INR 2000 requires one approval; INR 2000.01 requires two; this was tested at both boundaries.
- **Cancellation approval.** `POST /api/chat/cancel` first verifies conversation ownership and resolves the actual owned order with `track_order`, checks `canCancel` and returns an approval card containing the real order. No cancellation happens before approval. Approval calls `cancel_order` through the official MCP client with server-held `confirmed: true`; eligibility remains `PLACED` and `ACCEPTED`. If the order has advanced, the service returns 409 `TOO_LATE_TO_CANCEL` with the actual current status from `track_order`. Repeated cancellation returns the stored cancelled order and creates no second cancellation timeline event. Cart items are not restored and no refund behaviour is invented. Cancellation approvals also expire after 10 minutes.

### Idempotency, concurrency, stale previews and security

- **Retries and uncertain outcomes.** The same persisted `chat-<approval UUID>` key is reused across retries. A lost or uncertain MCP transport response leaves the approval stage unchanged and returns 503 `APPROVAL_UNCERTAIN`; retrying the same action reuses the same preview, key and (for the second action) `secondApprovalId`, and existing checkout idempotency replays the same order. A double click, duplicate HTTP request, concurrent tab, repeated first/final approval or client disconnect does not create a duplicate order.
- **Expiry and stale checks.** Previews and cancellation approvals keep the existing 10-minute lifetime. Before placement the service checks preview expiry with the server clock, compares the preview's saved active-constraint snapshot with the current effective conversation constraints (diet, allergens, budget, mode and delivery limit) and rejects changes with 409 `CONSTRAINTS_CHANGED`. The MCP checkout service remains authoritative for cart version, restaurant/item availability, actual prices, saved profile diet/allergens, missing allergen data, budget, delivery limits, frozen lines and total. Stale or expired previews return clear recovery instructions and never silently reprice or replace dishes; the user must request a fresh preview.
- **MCP execution policy.** General LLM orchestration keeps `PERMITTED_CHAT_TOOLS` (six read/cart/preview/tracking tools) and rejects `place_order`/`cancel_order`. The approval service has a separate `APPROVAL_PERMITTED_TOOLS` set containing only `place_order`, `cancel_order` and `track_order`, uses owner-bound short-lived delegated `pat_` credentials issued per request, validates the trusted MCP endpoint and closes the client and revokes the credential in `finally` on success and failure. No shared administrator token is used.
- **Secret protection.** Raw MCP confirmation IDs, `secondApprovalId`, idempotency keys, delegated tokens, API keys, database URLs and raw internal errors are never returned in approval results, model context, chat SSE or generic logs. Responses contain only authoritative safe order/approval data. A browser click is an application approval action and does not prove physical human identity.

### Frontend contract for Phase 4.7

Phase 4.7 components should consume `preview_ready.preview.approvalReference`, `approvalStage` and `requiredApprovals`. Disable the approval button while submitting and show a pending state; this is only a UX safeguard because server checks remain mandatory. On a 202 first approval, replace the button with a separate second-confirmation card whose action sends `confirmSecond: true`; never send both actions from one click. Handle `awaiting_approval`, `awaiting_second_approval`, `placed`, `cancellation_requested`, `cancelled`, `expired`, `stale` and `failed` explicitly. On `APPROVAL_UNCERTAIN`, retry the same action without generating a new reference or key. Refresh the shared cart and order history after placement. Show expired/stale recovery as a request for a fresh preview. Show the actual tracked status after cancellation and the actual current status for too-late cancellation. Render all server text as plain text. Fetch the private delivery address from the authenticated profile/order endpoint when the card needs it; do not expect it in model context or SSE.

### Tests, local verification and limits

- **Offline tests.** `test/approval.test.ts` adds 17 focused tests using the real MCP server handler, official SDK fixtures and real commerce services. They cover the authenticated endpoint, unauthenticated/foreign-origin/tampered/foreign-account rejection, strict unknown-field rejection, single approval below and exactly at INR 2000, INR 2000.01 double approval, first approval creating no order, separate second action, premature second rejection, repeated first and final approval, concurrent first/final requests, stable idempotency, lost-response reconciliation, stale cart, expired preview, changed conversation constraints and saved profile, allergen/diet/price/restaurant-closure rechecks, actual cart clearing, LLM placement/cancellation refusal, cancellation confirmation, too-late and repeated cancellation, cross-account order/conversation isolation, credential redaction/cleanup, cancellation expiry and safe preview event contracts. `npm test` passes 298 unit/API tests (17 new; baseline 281); `npm run test:data` passes 27.
- **Local runtime.** `scripts/verify-chat-phase46.ts` ran with a mocked streaming LLM, the real local MCP server on port 3112 and the development Neon branch, with `ORDER_SIMULATION_SPEED=1` only on that verification server. It passed A-P for one simulated order: eligible search, real add, preview with zero orders, authenticated approval, exactly one order, repeated approval replay, empty cart, tracking, cancellation request without cancellation, explicit cancellation approval, actual CANCELLED status, repeated cancellation and one cancellation timeline event. The high-value flow passed: premature second rejection, first approval with zero orders, repeated first approval with zero orders, explicit second approval creating one order and repeated final approval with no duplicate. Live OpenRouter requests: 0. Delegated credentials were revoked and the final run left 0 active chat tokens.
- **Development database side effects.** The final successful run created 2 `phase46-*@example.test` accounts, 2 simulated orders (1 CANCELLED, 1 PLACED), 2 previews, 3 approvals, 2 conversations, 12 messages and 12 revoked delegated tokens. Earlier failed verification attempts (one transient cart read retry and one pre-fix high-value run) left 4 additional accounts, 3 orders (2 CANCELLED, 1 PLACED), 3 previews, 5 approvals and one non-empty cart with 6×D2110. Total left in development Neon: 6 test accounts (`phase46-single-1798185101587`, `phase46-high-1798185151473`, `phase46-single-1798185280325`, `phase46-high-1798185319237`, `phase46-single-1798185605539`, `phase46-high-1798185640084` at `@example.test`), 5 simulated orders (3 CANCELLED, 2 PLACED), 5 previews and 8 approval rows. No production database was touched.
- **Validation.** `npm test` 298/298 passed; `npm run test:data` 27/27 passed; `npm run typecheck` exit 0; `npm run lint` exit 0 with no warnings; `npm run build` exit 0; `git diff --check` exit 0; `npx prisma validate` exit 0; `npx prisma migrate status` reports all 8 migrations applied. `npm audit --omit=dev` exits 1 with the known two high `mysql2` entries (`GHSA-f763-mv98-7rv9`); no `npm audit fix --force` was run.
- **Remaining limitations and Phase 4.7 handover.** The full Genie approval UI is not built or browser-verified. No live OpenRouter request, hosted Vercel deployment, production migration or production order verification was performed. The 60-per-minute approval rate limiter is a process-local backstop, not a distributed quota, and expired `ChatApproval` rows have no cleanup job yet. Approval still relies on the authenticated application session and does not claim to prove physical human identity. Phase 4.7 should build the approval and cancellation cards against the typed contracts above, keep second confirmation separate, and rely on server-side validation rather than disabled buttons.

## Genie frontend, approval cards and live shared cart (Phase 4.7)

Freebuff implemented Phase 4.7 from baseline `98beed5` (Phase 4.6). The focused chat page consumes the existing authenticated chat, approval, order, cart and session APIs; no commerce rule or tool allowlist was duplicated in the browser and no order or cancellation is performed by a UI shortcut.

### Chat, streaming and visible work

- **Dedicated page and navigation.** `/genie` is a client-rendered Genie chat page with the existing site header, session provider and shared cart provider. The header adds a `Genie chat` link with active-route styling at wide widths, plus a compact `Genie` header entry that appears whenever the existing main navigation collapses (at `<= 920px`, and for signed-in users with the Orders button at `<= 1080px`). The brand and location links resolve correctly from `/genie` back to homepage anchors, and homepage, catalogue, cart, auth, checkout and orders behavior is unchanged.
- **One POST, no automatic replay.** `POST /api/chat` is sent once with `Accept: text/event-stream` and the existing session cookie. `readChatSse` parses `conversation_started`, `tool_started`, `tool_completed`, `tool_failed`, `assistant_delta`, `assistant_completed`, `cart_updated`, `preview_ready`, `clarification_required`, `error` and `done`. A turn keeps its `conversationId` for multi-turn follow-ups; `New conversation` resets it. `Stop` aborts the stream with `AbortController`; a 401 expires the UI session. A stopped, failed, incomplete or malformed stream never looks complete and is never retried automatically. Event de-duplication uses `executionId`, `sequence` and tool callback IDs; the final authoritative `assistant_completed` reply replaces accumulated deltas so assistant text is not duplicated.
- **Actual tool activity and recommendations.** The chat shows pending, completed and failed MCP tool cards with safe titles, call IDs, sanitized summaries and bounded argument facts. `tool_completed` for validated `search_restaurants`/`get_menu` results may include up to 10 `recommendations` objects added in `src/chat/orchestration.ts` and validated by `src/chat/sse.ts`: `dishId`, `name`, `restaurantId`, `restaurantName`, `city`, `cuisine`, `rating`, `priceRupees`, `totalRupees`, `quantity`, `kind`, `jainFriendly`, `spiceLevel`, `etaMinutes` and declared allergen tags. The page renders these as real dish cards with price, ETA, diet/Jain, spice and declared allergens. Cards have no direct add button; users ask Genie in chat so the normal explicit cart-request and server safety checks apply. Missing allergen data stays unknown and model/restaurant text is plain text.
- **Limits shown honestly.** Constraint chips distinguish the active reply's constraints and whether each came from the saved profile or the temporary chat request (diet, excluded allergens, budget with strict `under` or inclusive `up to` wording, max delivery time, cuisine, spice and quantity).
- **Live shared cart.** `CartProvider` now also exposes the current cart, error and a silent single-flight `refresh`. The Genie panel reads that same provider, not a local Genie cart, and refreshes after `cart_updated`, approved/cancelled actions, uncertain mutations, stream cancellation, page focus/visibility and a 5-second visible-tab poll. `mergeCartVersion` prevents an older poll response from overwriting a newer cart, and the poller stops on unmount. Manual Refresh and focus refresh share the same single-flight guard.

### Preview, approval, receipts and cancellation

- **Real preview only.** The preview card is built from `preview_ready.preview` and shows restaurant, item names and quantities, total, ETA, expiry, required approvals, current stage and the explicit notice that no order has been placed yet. `approvalReference` is kept in component state only, sent only in approval request bodies and never displayed, logged or added to model context.
- **Single and double approval.** For totals up to and including INR 2000 the single action sends `POST /api/chat/approve` with `{approvalReference}`. For totals above INR 2000 (INR 2000.01 and above) the first action uses the same single field; when the server returns 202 `awaiting_second_approval`, the UI shows a separate second-confirmation card whose button sends `{approvalReference, confirmSecond: true}`. The first click can never become the second approval; buttons disable while pending, a synchronous lock blocks duplicate clicks and two separate actions are required. Exactly INR 2000 keeps the single-approval path. Receipts and the order history button appear only from a server `placed` result, after which the shared cart refreshes.
- **Typed outcomes and recovery.** All `ApprovalResult` states (`awaiting_approval`, `awaiting_second_approval`, `placed`, `cancellation_requested`, `cancelled`, `expired`, `stale`, `failed`) and codes (`APPROVAL_UNCERTAIN`, `SECOND_APPROVAL_NOT_READY`, `INVALID_APPROVAL_STAGE`, `TOO_LATE_TO_CANCEL`) are handled explicitly. Uncertain or missing responses offer retry of the same action/reference/stage; expired and stale previews disable the old approval and offer to request a fresh preview; stage and validation errors show safe server messages without unsafe automatic actions.
- **Receipt, tracking and order history.** The receipt shows the actual order ID, restaurant, lines, quantities, total, server status, ETA and placement time. Track order opens the existing order tracking dialog/history with the real lifecycle steps (`PLACED`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`) and actual `CANCELLED` state; no milestones are fabricated. Tracking through chat uses the read-only `track_order` result.
- **Cancellation.** `Request cancellation` sends `POST /api/chat/cancel` with `{conversationId, orderId}` and waits for a cancellation approval card; it does not cancel on its own. `Approve cancellation` sends `POST /api/chat/approve` with only `{approvalReference}` (never `confirmSecond`). The UI shows `Cancelled` only after server confirmation and keeps the actual timeline/status from the server; too-late, expired, stale, uncertain and network-error paths are surfaced safely. No cart restoration or refund is invented.

### Security, presentation and verification

- **Browser boundary.** The browser makes no direct MCP calls and submits no prices, totals, user IDs, confirmation IDs, second-approval IDs, idempotency keys or credentials. It renders React plain text only (no `dangerouslySetInnerHTML`) and redacts credentials/references defensively. Existing same-session, CSRF/origin and server approval validation remain authoritative.
- **Responsive, accessible UI.** The chat layout, cards, approval/cancellation panels and cart drawer are responsive, with the cart collapsing into a toggleable panel, a sticky composer, labelled controls, focus styles, screen-reader live/status text, visible loading/empty/error states, `prefers-reduced-motion` handling and long-text wrapping. Styling reuses the existing warm palette and type.
- **Focused tests.** `test/genie-frontend.test.ts` adds 19 tests for auth/input, one-shot SSE POST and no replay, event validation/dedup and conversation retention, malformed/aborted streams, tool states, redaction and plain-text rendering, saved vs chat limits, recommendation cards, cart version/single-flight polling, single/double approval separation and duplicate clicks, stale/expired/uncertain/stage recovery, cancellation request/approve/too-late/recovery, client request bodies and fragmented SSE. `test/streaming.test.ts` adds one real-MCP recommendation-card test. `npm test` passes 318 unit/API tests (baseline 298; 20 new); `npm run test:data` passes 27.
- **Local runtime and browser verification.** A mocked streaming LLM on `127.0.0.1:3199`, a Next dev server on port `3118` with `ORDER_SIMULATION_SPEED=1`, the real local MCP endpoint and the development Neon branch were used. Live OpenRouter requests: 0. In the in-app browser at its default 800px CSS viewport: a newly signed-up local account loaded `/genie`; the starter prompt rendered 9 real recommendation cards and safe tool summaries; `Add 1 of D2107` updated the shared cart to 1 x Rava Upma (INR 272.00); preview showed no order; single approval placed one simulated order, showed its actual receipt and emptied the cart; Track order opened the existing tracking dialog; chat `Track order` showed the real status; cancellation request created a card without cancelling, and explicit approval then showed server-confirmed `Cancelled`; the high-value flow with 8 x Rava Upma (INR 2,176.00) showed two required approvals, the first click produced only the separate second-approval card with zero receipts and an unchanged cart, and the second click placed one order and emptied the cart. The compact header `Genie` entry appeared when the main nav was hidden and navigated to `/genie` without horizontal overflow. No `apr_`, `pat_`, confirmation, second-approval, idempotency or raw order-token values were found in the rendered body. The 390px layout was checked by CSS review in this run, not by live device emulation.
- **Commands run after the final edit.** `npm test` 318/318 passed (exit 0); `npm run test:data` 27/27 passed (exit 0); `npm run typecheck` exit 0; `npm run lint` exit 0; `npm run build` exit 0 with `/genie` statically built; `git diff --check` exit 0 (CRLF notices only); `git status --short` shows only intended Phase 4.7 files. `npm audit --omit=dev` exits 1 with the known two high `mysql2` entries (`GHSA-f763-mv98-7rv9`); `npm audit fix --force` was not run.
- **Local side effects and remaining limits.** The browser flow created one `phase47-ui-*@example.test` development account and two simulated orders (one CANCELLED, one PLACED); both orders were placed through the real approval path and the shared cart ended empty. The cancelled order did not restore the cart. No production database, hosted deployment or live OpenRouter call was used. The 390px mobile layout still needs a real device/emulator pass before deployment, and the existing process-local approval rate limiter, missing expired-approval cleanup and simulated payment/delivery boundaries from earlier phases remain.

## Production integration and live verification (Phase 4.8)

Deployed revision `3a9bfc4` (`https://twiggy-genie-ebon.vercel.app`) adds explicit Node.js `maxDuration` limits (`60` s on `/api/chat`, `30` s on `/api/chat/approve`, `/api/chat/cancel`, and `/mcp`) to protect the 55-second chat orchestration deadline and 15-second Neon/MCP timeouts on Vercel.

- **Production database & routes.** `npm run db:release -- status` passed both Pooled and Direct checks on `ep-old-block-bie1ysgu/neondb` with all 8 migrations applied (`20261224185057_add_conversations` and `20261225090000_chat_approvals` included). Live SSR routes `/` and `/genie` returned HTTP `200`, unauthenticated `/api/profile`, `/api/cart`, `/api/orders`, `/api/chat`, `/api/chat/approve`, `/api/chat/cancel` and `/mcp` returned `401`, `GET /api/chat` returned `405`, and non-ordering `scripts/smoke.ts` passed Bengaluru search and demo login/logout.
- **Hosted MCP & Inspector CLI.** Non-ordering `npm run mcp:smoke` passed against `https://twiggy-genie-ebon.vercel.app/mcp`. The official `@modelcontextprotocol/inspector --cli` verified `tools/list --strict` (`0` schema errors across all 8 tools; 2 JSON Schema `type: ["...","null"]` portability warnings on `place_order`) and `search_restaurants` (`Sweet Corner 85` / `D2114` at ₹272.00, 20 min). A live `pat_` personal token connection to `/mcp` also succeeded (`8` tools).
- **High-value `> ₹2,000` MCP lifecycle.** A dedicated Bengaluru test account (`stageb-highval-*@example.test`) added `6 × D2110` (`₹2,046.00`) via MCP, confirmed shared REST cart parity, generated a preview, verified that first `place_order` and duplicate first `place_order` both returned `confirm_again` with `0` orders, placed exactly `1` order with `secondApprovalId`, verified idempotent replay (`replayed: true`), tracked `ACCEPTED` status (`simulationSpeed: 10`), and cancelled idempotently (`PLACED → ACCEPTED → CANCELLED`).
- **Confirmed live defect & remaining gaps.** `POST /api/chat` on production returned HTTP `502 MCP_CONNECTION_FAILED` (`Could not connect to the MCP server.`) before calling OpenRouter (`0` live LLM completions consumed; `GET /api/v1/key` confirmed `is_free_tier: true`, `usage_daily: 0`). Because `/mcp` works directly with `pat_` tokens, the Vercel runtime `MCP_SERVER_URL` setting or self-request network configuration needs inspection/correction in the Vercel Dashboard before live Genie turns and Phase 5 `npm run eval` can run. Live 1280px/800px/390px browser viewport checks were blocked locally because Chrome remote debugging (`DevToolsActivePort`) was unavailable.

### Stage B Final — live Genie and lifecycle verification (local production build, 25 Dec 2026)

Because hosted `POST /api/chat` still returned `502 MCP_CONNECTION_FAILED` pre-LLM (0 OpenRouter requests), live Genie verification ran on a local production build (`next start` on `127.0.0.1:3210`, same commit `3a9bfc4`) using production Neon (`ep-old-block-bie1ysgu/neondb`), hosted MCP `https://twiggy-genie-ebon.vercel.app/mcp`, and live OpenRouter through a counting proxy. The proxy enforced a hard max of 12 outbound requests and logged usage/latency.

- **Part A live Genie (dedicated account `phase48b-single-*@example.test`, Bengaluru, veg, peanut excluded, budget ₹500, 30 min).**
  - Turn 1 "Find vegetarian food under Rs. 300 without peanuts within 25 minutes." → real `search_restaurants` (city Bengaluru, diet veg, peanut excluded, budget 300 under, max 25); 3 restaurants / 13 eligible dishes; 8 recommendations. SSE events: conversation_started, tool_started, tool_completed, assistant_delta, assistant_completed, done.
  - Turn 2 "Make it spicy, level 4, and keep all my previous restrictions." → same conversation ID; real search with minSpice 4, maxMinutes 25, budget 300 under, veg, peanut; 1 restaurant / 1 dish; recommendation D2114 Mysore Masala Dosa (Regular), Sweet Corner 85, ₹272, spice 4, ETA 20, no declared allergens.
  - Turn 3 "Add one Mysore Masala Dosa (Regular) from Sweet Corner 85 to my cart." → real `add_to_cart` D2114 ×1 (veg/peanut/budget 300 under/25); cart event version 1, restaurant R085, ₹272, budget ₹299.99, remaining ₹27.99, ETA 20, one approval; REST cart matched (version 1, itemCount 1, 27200 paise, D2114×1).
  - Turn 4 "Preview my order." → server `view_cart` + real `preview_order {cartVersion:1}`; preview ready, ₹272, ETA 20, expires `2026-12-25T11:54:12.326Z`, confirmationsNeeded 1, approvalStage `awaiting_approval`; zero orders before approval.
  - No sensitive IDs (apr_/pat_/confirmation/second-approval/idempotency) appeared in the rendered body (leak check passed).
- **Defect found and fixed.** The live model sent literal `"None"` for optional `cuisine`/`dishName`, causing zero actual search results. Added narrow placeholder filtering in `sanitizeForwardArgs` (`src/chat/orchestration.ts`) to drop `"none"`, `"null"`, `"undefined"` and empty optional search text filters; regression test added in `test/orchestration.test.ts`. Focused test 22/22 passed. Production not redeployed.
- **Part B single approval (same account).**
  - First `POST /api/chat/approve {approvalReference}` → 200 placed; order `39f35a14-ea9a-4f59-a3e0-c9139d0cf9ba`, status PLACED, `2026-12-25T11:45:25.134Z`, total ₹272, ETA 20, replay false, cache-control `private, no-store`.
  - Duplicate same request → 200 same order ID, `replayed:true`.
  - Cart after placement: version 2, empty, total 0; `/api/orders` showed exactly 1 order; `simulationSpeed:10`.
  - REST tracking at 11:45:53Z → ACCEPTED, timeline PLACED 11:45:25.134, ACCEPTED 11:45:37.134, PREPARING null, canCancel true, estimatedDeliveryAt 11:47:25.134.
  - Cancellation request at 11:46:34Z → 409 `TOO_LATE_TO_CANCEL`, trackedOrder status PREPARING, PREPARING at 11:46:01.134Z, canCancel false; order remained PREPARING. No cancel approval existed (expected too-late, not a success).
  - Hosted MCP `track_order` on the same order → DELIVERED with full timeline (PLACED 11:45:25.134, ACCEPTED 11:45:37.134, PREPARING 11:46:01.134, OUT_FOR_DELIVERY 11:46:49.134, DELIVERED 11:47:25.134); `view_cart` → empty version 2.
- **Part C high-value flow (dedicated account `phase48b-high-*@example.test`, budget ₹5000, max 60 min).**
  - MCP cart: `add_to_cart` D2114 ×8 = ₹2176, `view_cart` confirmed version 1, 8 items, ₹2176, remaining ₹2824, confirmationsNeeded 2.
  - MCP `preview_order` → confirmationId `ord_JrAfR2syfqoUaqfMtfBZxzecf0t0ysiYLNsjE4JFG6c`, cartVersion 1, total ₹2176, confirmationsNeeded 2, expires `2026-12-25T13:36:54.176Z`.
  - First `place_order` (approved, idempotencyKey) → `confirm_again`, secondApprovalId `9d62fac2-72d8-4ffd-ab42-7d1da20c64d9`, 0 orders.
  - Duplicate first (same args) → `confirm_again`, same secondApprovalId, 0 orders (duplicate first cannot satisfy second).
  - Second `place_order` (approved, idempotencyKey, secondApprovalId) → placed, order `53d0af24-c32d-4a54-99c2-126157542366`, ₹2176, 8 items, PLACED, `2026-12-25T13:28:35.537Z`.
  - Duplicate final (same args with secondApprovalId) → `replayed:true`, same order ID.
  - Cart after placement: version 2, empty, total 0.
  - `track_order` initially PLACED (canCancel true); cancellation attempted with `confirmed:true` returned `TOO_LATE_TO_CANCEL` (PREPARING at 13:29:11.537Z, canCancel false); order remained PREPARING. Cancel eligibility window missed (too late), reported as actual status.
- **Part D browser checks (local app `http://127.0.0.1:3210/genie`, signed-out view).**
  - 1280×800: two-column layout (chat card left, live cart card right), nav links visible, no horizontal overflow observed.
  - 800×600: stacked layout, chat card fills width, cart panel below fold, scrollbar present.
  - 390×844: single-column mobile layout, compact header (icon buttons), chat card full width, prompt buttons stacked, no obvious breakage.
  - Evidence: screenshots captured at all three sizes (saved to system temp, not committed).
- **Part E LLM budget.** Counting proxy logged 10 outbound requests (2 failed first Turn 1 + 8 successful Turns 1–4), all HTTP 200, model `nvidia/nemotron-3.5-super-vl:free`, total cost 0. No HTTP 429. Hard max 12 left 2 unused. No additional LLM calls made after Turn 4.
- **Part F validation.** `npm test` 319/319 passed; `npm run test:data` 27/27 passed; `npm run typecheck` exit 0; `npm run lint` 0 errors (1 warning from a temp script, removed); `npm run build` exit 0; `git diff --check` exit 0 (CRLF notices only). Baseline 345 + 1 new test = 346 total automated tests.
- **Hosted `/api/chat` still blocked.** Confirmed again: `POST /api/chat` on `https://twiggy-genie-ebon.vercel.app` returns `502 MCP_CONNECTION_FAILED` pre-LLM. Production not redeployed; fix is local only.

## Phase 4.8C update (2026-12-25)
- Added safe server-side MCP connection diagnostics; no secrets logged or exposed.
- Hosted `POST /api/chat` still returns `502 MCP_CONNECTION_FAILED` pre-LLM; root cause requires Vercel Production runtime logs.
- See `docs/AI_LOG.md` for manual log retrieval and correction steps.

## Phase 4.8D update (2026-12-25)
- Hosted search verified: "Find spicy vegetarian food under Rs. 300." returned 18 eligible restaurants and 140 eligible dishes; 10 cards shown. Multi-turn follow-up "Make it spice level 4 or above and deliver within 25 minutes. Keep all my previous restrictions." returned 1 restaurant and 1 dish: Sweet Corner 85, Mysore Masala Dosa (Regular), D2114, Rs. 272, 20 min ETA, spice 4/5, vegetarian, no declared allergens.
- Confirmed response defect: after the second search the assistant text was the incomplete JSON-like fragment `{"reply": "`. Recommendation cards and applied constraints were correct.
- Correction: final assistant replies are now validated. Usable plain text and complete JSON wrappers (`{"reply": "...", "intentUpdate": {...}}`) are accepted. Empty, whitespace-only, truncated or invalid structured replies fall back to a deterministic natural-language summary built from validated tool results. No extra LLM call and no mutation retry occurs on fallback. With no successful tool result, the request returns `EMPTY_RESPONSE` (502).
- Spice interpretation: "spicy" now maps deterministically to `minSpice: 3`; "mildly spicy" 1, "medium spicy" 2, "very spicy" 4, "extremely spicy" 5. Explicit numeric spice requirements (for example "spice level 4") take precedence.
- Hosted `/api/chat` MCP connection issue remains unresolved; Phase 5 `npm run eval` is still blocked on it.
