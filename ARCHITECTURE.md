# How a cart becomes an order

## Identity and saved preferences

Browser sign-up creates a user, profile and session in a single nested Prisma
write. New passwords use async Argon2id with a fresh 16-byte salt,
19 MiB of memory, two passes, one lane and a 32-byte output. The existing
passwordHash column stores a PHC string. Verification accepts only the
configured format and the previous scrypt-v1 format (N=65536, r=8, p=2).
Missing users and invalid records still run the current password function.

For an existing scrypt login, the server verifies the submitted password
before deriving its Argon2id replacement. A nested Prisma update checks the
owner and previously verified hash, saves the replacement when needed and
creates the session atomically. A changed record returns 409 so the user can
retry. A second successful login keeps the Argon2id hash. Existing sessions
stay valid. Dormant accounts keep their old hash until password login.

Two fixed UUIDs and reserved emails separate the public demo accounts.
An explicit transaction creates only missing user/profile pairs. It aborts
on an unexpected ID, email or account type. Visitors sharing one demo login
share that profile and can manage its tokens. Demo data must be fictional.
The evaluation endpoint still creates a new identity for every valid call.

Session tokens contain 32 random bytes. Only the SHA-256 digest is stored. Browser
sessions use a seven-day HttpOnly, SameSite=Lax cookie with Secure on HTTPS
or in production. Logout revokes the current digest.

The evaluator gets a separate, one-hour bearer credential for a fresh user
without an email or password. For search, an Authorization header takes
precedence over cookies. A malformed, expired or revoked credential fails
closed. The session resolver checks the account type as well as expiry
and revocation. Opening the profile dialog fetches current settings with
`GET /api/profile`. This read also accepts personal and evaluation tokens.
`PUT /api/profile` requires a matching browser origin and session so a
connected assistant cannot change the user's restrictions. Both operations
derive ownership from the credential. A user ID in the request is rejected.

The access token migration assigns older registered credentials to WEB
and older evaluation credentials to EVALUATION. PERSONAL tokens are new.
Only the creation response contains the 32-byte random personal credential
encoded with a `pat_` prefix. Its lifetime is 30 days. Listing and revocation
filter on owner, PERSONAL kind, expiry and revocation. Revoking a foreign
or inactive ID returns the same 404. Logout targets only the WEB digest.

`authenticate` distinguishes absent credentials from invalid ones for
guest search. `requireUser` rejects either case on protected operations.
A signed-in page sends `X-Twiggy-View`, a marker derived from the session
with a separate hash input. It cannot authenticate a request. If another
tab removes or replaces the cookie, the marker no longer matches. Search
returns 401 and the UI clears the results and asks the user to sign in.
The form also submits the checked, disabled allergen values explicitly.
The server always reapplies the stored restrictions for valid credentials.

Search combines the saved and requested allergen sets, takes the more
restrictive diet and enforces both spending limits. A request can narrow a
preference. Broadening saved preferences requires a deliberate profile edit.
The address is stored as text and ETA uses the city's demo coordinates.
City-only evaluation profiles get an explicit demo delivery point.

The profile migration adds `maxDeliveryMinutes` with a database check for
1–1,440 minutes. Registered accounts start at 60, the previous signed-in
search default. A missing registered limit stops account loading. Evaluation
accounts use null because the token contract carries no time limit.
`quoteCart` compares the slowest preparation time plus one trip against
the smaller of the saved and requested limits. Either limit can stand
alone. An equal ETA qualifies. Search calls this same function for each
dish. Cart edits quote the complete proposed draft.

## Persistent cart

```mermaid
flowchart TD
    UI["Dish cards and drawer"] --> API["Cart routes"]
    API --> Auth{"Verified owner?"}
    Auth -->|No| Reject["Reject request"]
    Auth -->|Yes| Load["Read profile, cart and trusted menu rows"]
    Load --> Plan["Check version and propose changes"]
    Plan --> Quote{"Does the whole draft qualify?"}
    Quote -->|No| Keep["Return reason and unchanged cart"]
    Quote -->|Yes| Save["Save lines, limits and version together"]
```

`handleCart` validates input and resolves the owner. The server-only
`runCart` service accepts that owner and an action. This keeps HTTP,
future MCP tools and checkout from maintaining separate price rules.
There is no owner, price or restaurant field in the write payload.

Reads use a repeatable-read snapshot. Writes take a row lock on the
owner's profile before loading the cart at read committed isolation.
This row exists even for a first add, so two simultaneous requests
cannot both start from an empty draft. Other users can edit independently.
The trade-off is a short wait for a concurrent edit by the same owner.
A version condition is checked after the lock. The UI refreshes on a
conflict and leaves the decision to retry with the user.

`planCart` builds a new draft in memory. The profile is always read again.
The draft remembers extra constraints across page loads and quantity edits.
Budget and time use the lower limit, diets use the more restrictive choice,
and exclusions accumulate. A strict ₹300 cap is stored as 29,999 paise.
These restrictions stay until the last line is removed. This conservative
rule can require clearing a cart to relax an earlier request.

Every nonempty proposal passes through `quoteCart`. Only a valid edit
returns a write plan. The same transaction updates the version and the
affected line, or deletes all lines on clear. Emptying retains the cart ID
and version history. A later profile edit can make a stored line ineligible.
A read reports that problem without silently removing items. Preview and
placement recheck eligibility even when the version still matches.

## Runtime search

Search and cart routes share one Next.js App Router project.

```text
GET / → src/app/page.tsx → DishSearch → POST /api/search
                                         ↓
                                 handleSearch → validateSearch
                                         ↓
                                readSearchCatalogue ↔ Neon
                                         ↓
                                     findDishes → quoteCart → foodConflict
                                         ↓
                                  JSON results → DishCards
```

- The layout and page are Server Components. The page renders the header
  and a Client Component for the form, request state and result sorting.
  The browser loads the initial demo through the same endpoint as later searches.
- The handler resolves a supported city to server-owned coordinates.
  Guests start in Bengaluru. Request prices, raw restaurant records and
  alternate coordinates are rejected. Currency uses integer paise.
  Strict `under` reduces the request cap by one paisa.
- The handler validates the request and numeric ranges before invoking its
  catalogue provider. The route supplies a lazy server-only Prisma singleton
  using pooled `DATABASE_URL`. The build needs no live queries or raw files.
  The handler adds the food kind to each result and returns only public fields.
  Input errors return 400, catalogue failures 503 and unexpected search
  failures 500. An available catalogue with no matches gives 200 and `[]`
  in the results field. There is no JSON fallback.
- Strict TypeScript uses bundler resolution and permits explicit `.ts`
  imports for Node's existing test runner. `next typegen` generates a fresh
  set of route declarations for `tsc`. The duplicate development copy is
  excluded to avoid declaring the same global layout types twice.

### Repository and tests

`src/lib/search-catalogue.ts` uses a nested Prisma selection for open
restaurants in the requested city and their dishes. On development Neon
the Bengaluru search issued two SELECTs for 18 restaurants and 450 dishes.
There is no query per restaurant. If no restaurants qualify, a small
existence check distinguishes an empty database from an empty candidate set.

The repository validates structured records and indexes them by official ID.
The search view omits restaurant hours, price band and dish rating. The
full offline catalogue fits the same read-only map types. Database prices
are already in paise. Each request reads fresh menus. Results sort by ETA,
then total paise, then dish ID. The current implementation processes the
entire open city menu in memory for each request.

`npm test` uses synthetic menus and injected failures. `npm run test:data`
injects the JSON loader output. Neither needs credentials. With a local
app connected to seeded development Neon, `npm run db:search` compares
ordered HTTP responses against that offline reference.

## Shared commerce code

`foodConflict` checks one dish. `quoteCart` checks every line in a proposed
cart and computes the price and ETA. Both functions take plain values so that
tests can cover them without a database or language model. Neither writes data.

`loadCatalogue` reads the two v1 JSON files into maps keyed by official ID.
Dishes can share names at the same restaurant. For example, R001 has two
Rava Upma listings, D0003 at ₹343 and D0004 at ₹286. IDs keep them distinct.
The loader selects structured restaurant fields and drops descriptions.

`findDishes` filters local open restaurants, computes the great-circle distance
once per restaurant, and calls `quoteCart` on each candidate. This keeps search
and checkout estimates consistent. Search uses the stored open flag.
The importer preserves the supplied hours. Query filters are explicit.
Only the offline checks read intent expectations.

## Remote MCP foundation (Phase 3.1)

```mermaid
flowchart TD
    UI["Genie chat and cart"] --> Agent["Server-side agent (planned)"]
    Agent --> MCP["Stateless Streamable HTTP /mcp"]
    Client["External MCP client / Inspector"] --> MCP
    MCP --> Auth["Bearer auth (pat_ / eval_)"]
    Auth --> DB[("Postgres")]
    MCP --> Server["Request-scoped McpServer"]
    Server --> Tools["search_restaurants / get_menu (Phase 3.3)"]
    Tools --> Commerce["src/lib/restaurants.ts service"]
    Server --> CartTools["add_to_cart / view_cart (Phase 3.4)"]
    CartTools --> Cart["runCart → planCart → quoteCart"]
    Server --> CheckoutTools["preview_order / place_order (Phase 3.5)"]
    CheckoutTools --> Checkout["runCheckout → checkoutTerms / approvalStep / recheck"]
    Server --> OrderTools["track_order / cancel_order (Phase 3.6)"]
    OrderTools --> Tracking["runTracking → advance"]
    API["Commerce HTTP API"] --> Commerce
    API --> Cart
    API --> Checkout
    API --> Tracking
    Commerce --> Rules["Food and cart rules"]
    Cart --> Rules
    Checkout --> Rules
    Commerce --> DB
    Cart --> DB
    Checkout --> DB
    Tracking --> DB
```

`src/app/mcp/route.ts` mounts `/mcp` on the Node.js runtime (`dynamic = "force-dynamic"`)
inside the same Next.js App Router project. Every request flows through:

1. **Origin validation** (`src/mcp/handler.ts`): Requests without an `Origin`
   header (CLI, desktop and proxy MCP clients) are allowed. Present `Origin`
   headers must parse as valid HTTP(S) origins matching the server's public
   origin; mismatches and `"null"` origins fail with `403`.
2. **Bearer authentication** (`src/mcp/auth.ts`): Accepts only `Authorization: Bearer <token>`
   with `pat_` (personal) or `eval_` (evaluation) prefixes, hashes with SHA-256,
   and resolves via `AccountStore.resolve(hash, kind)`. Web session tokens (`web_`),
   browser cookies, revoked/expired tokens, missing profiles and token-kind
   mismatches fail closed with `401` and a `WWW-Authenticate: Bearer` challenge.
   Storage errors return `503` without leaking internal details. Raw tokens are
   never stored, logged or copied into `authInfo.token`.
3. **Stateless transport lifecycle** (`src/mcp/handler.ts`, `src/mcp/server.ts`):
   Only `POST` is accepted (`GET`, `DELETE`, `PUT` and `PATCH` return `405`
   with `Allow: POST` so clients like `StreamableHTTPClientTransport` do not
   open dangling SSE streams on serverless functions). Each `POST` constructs
   a fresh `McpServer` (`name: "twiggy-genie"`, `version: "0.1.0"`,
   `capabilities: { tools: {} }`) and `WebStandardStreamableHTTPServerTransport`
   with `sessionIdGenerator: undefined` and `enableJsonResponse: true`,
   handles the JSON-RPC payload, enforces `Cache-Control: private, no-store`
   and `Vary: Authorization, Origin`, and closes both instances in `finally`.

Phase 3.3 registers the read-only catalogue tools `search_restaurants` and
`get_menu` on every request-scoped server. Phase 3.4 adds `add_to_cart` and
`view_cart`, which reuse the same persisted cart service as `/api/cart`. Phase
3.5 adds `preview_order` and `place_order`, which reuse the same persisted
checkout service and `OrderPreview`/`Order` tables as `/api/orders/preview`
and `/api/orders/place`. Phase 3.6 adds `track_order` and `cancel_order`,
which reuse `runTracking` and the shared `Order` table and timeline as the
REST order routes. Phase 3.2 supplies the shared search and menu services
called with the resolved `Identity` profile. These eight tools are the full
mandatory MCP tool list.

## Restaurant search and menu services (Phase 3.2)

```mermaid
flowchart TD
    Tool["MCP search_restaurants / get_menu (Phase 3.3)"] --> Service["src/lib/restaurants.ts"]
    Service --> Resolve["resolveRestaurantSearch / resolveMenuRequest"]
    Resolve -->|"invalid or unsafe"| Failure["Structured error"]
    Service --> Read["readSearchCatalogue / readRestaurantMenu"]
    Read --> Prisma[("Postgres via Neon adapter")]
    Service --> Rules["findDishes → quoteCart → foodConflict"]
    Rules --> Group["searchRestaurantsFromCatalogue (group, rank, page)"]
    Rules --> Menu["menuFromCatalogue (safety filter, dish-ID sort)"]
```

`src/commerce/restaurants.ts` holds the pure rules and
`src/lib/restaurants.ts` composes them with the existing Prisma catalogue
reads. Phase 3.2 does not register MCP tools; Phase 3.3 adds the tool layer on
top of this service. `/api/search` keeps its existing flat response.

- **Saved profile first.** Both services take the authenticated owner's
  `Preferences` as the source of identity and constraints. The search request
  can narrow the saved diet, add exclusions, lower the budget or shorten the
  delivery limit. It cannot broaden any saved limit or switch city; a
  mismatched `city` returns `CITY_MISMATCH`. Requests are rejected before any
  database read.
- **One pricing and safety path.** `resolveRestaurantSearch` converts the
  rupee request budget once into an inclusive paise cap (strict `under`
  subtracts one paisa; `upTo` keeps the amount), then calls `validateSearch`.
  `searchRestaurantsFromCatalogue` calls `findDishes`, which already calls
  `quoteCart` and `foodConflict` for each dish. The budget mode spelling
  `under` / `upTo` matches the REST search and cart APIs.
- **Grouping and ranking.** Eligible dish rows are grouped by the real
  restaurant ID from the catalogue map. A restaurant appears only when it has
  at least one eligible dish. Restaurants sort by their fastest eligible ETA,
  then their lowest eligible total for the requested quantity, then official
  restaurant ID. Dishes keep the `findDishes` order: ETA, total, dish ID.
  `limit` (default 5, max 20), `offset` (default 0) and
  `dishesPerRestaurant` (default 5, max 10) only slice the output; totals and
  per-restaurant `eligibleDishCount` always describe the full match set.
  `pricePaise` stays the unit price and `totalPaise` reflects quantity.
- **Menu availability and safety.** `readRestaurantMenu` reads one
  restaurant without the `open: true` filter so a closed shop is reported as
  `RESTAURANT_CLOSED` instead of unknown. The service checks the saved city
  before closure (`CITY_MISMATCH`), validates the `R001` ID shape before any
  query (`INVALID_INPUT`), and returns `RESTAURANT_NOT_FOUND` when the row is
  missing. `menuFromCatalogue` keeps only dishes where `foodConflict` returns
  null, so saved diet and declared allergens apply and missing allergen data
  stays excluded. Dishes sort by official ID. Each dish reports the exact
  declared allergen array from the catalogue; no safety claim is added.
- **Shared ETA.** `deliveryMinutes(distanceKm, prepMinutes)` in
  `src/commerce/quote.ts` is the single formula for travel minutes
  (`ceil(km × 3)`) plus preparation. `quoteCart` and the menu service both use
  it, so menu ETA and cart ETA cannot drift. `distanceKm` in output is rounded
  to one decimal for display only.
- **Failure boundary.** The Prisma service maps database errors, empty
  databases and malformed catalogue rows to `CATALOGUE_UNAVAILABLE` with a
  fixed message. The pure services return structured `{ ok: false, error }`
  values instead of throwing. The future MCP adapter can pass an identity
  profile directly; there is no caller-supplied user ID or raw SQL.

## Catalogue MCP tools (Phase 3.3)

```mermaid
flowchart TD
    Req["POST /mcp with Bearer token"] --> Handler["handleMcpRequest"]
    Handler --> Profile["Authenticated Identity.profile"]
    Handler --> Server["Fresh McpServer per request"]
    Server --> Reg["registerTool: strict Zod input + output schemas"]
    Reg --> Search["search_restaurants adapter"]
    Reg --> Menu["get_menu adapter"]
    Search --> Service["searchRestaurants / getMenu (Prisma)"]
    Menu --> Service
    Service --> Result["Structured outcome"]
    Result -->|ok| Success["Text summary + structuredContent"]
    Result -->|failure| Error["isError: true + safe Error [CODE]: message"]
```

`src/mcp/tools.ts` defines the strict Zod input and output schemas, the SDK
`registerTool` calls, the `McpCatalogueServices` interface, the rupee
formatter and the text summaries. `src/mcp/server.ts` registers the tools on
the request-scoped `McpServer`. `src/mcp/handler.ts` passes the authenticated
`Identity` (trusted `id` and `profile`) and the injected services to the
server; there is no shared mutable user state. `src/app/mcp/route.ts` binds
the Prisma-backed `searchRestaurants` and `getMenu` services from
`src/lib/restaurants.ts`, the cart service in Phase 3.4 and the checkout
service in Phase 3.5.

- **Boundary validation.** Inputs use strict Zod objects, so unknown keys such
  as `userId` or `accountId` are rejected before a service call. Enums cover
  city, diet, allergen tags and budget mode; numeric ranges and defaults are
  declared in the schema. The profile always comes from the Bearer token.
- **Currency boundary.** Services keep integer paise. The MCP adapter exposes
  exact two-decimal INR rupee strings (`priceRupees`, `totalRupees`) and
  accepts `budgetRupees` as a number or decimal string. It never exposes paise
  fields and preserves strict `under` versus inclusive `upTo`.
- **Size and paging.** A search response has at most 10 dishes across all
  restaurants: `dishesPerRestaurant` is capped at
  `max(1, floor(10 / limit))`, and `dishLimit` reports any reduction.
  Per-restaurant `eligibleDishCount`, `returnedDishCount` and
  `omittedDishCount` plus pagination `nextOffset`/`hasMore` keep truncation
  explicit. `get_menu` pages eligible dishes with `limit` 1-10 and `offset`;
  full `menuSize` and `eligibleDishCount` stay in every response.
- **Output and failure format.** Successful calls return a short text
  summary and `structuredContent` matching the declared output schema; the SDK
  validates output against that schema. Expected service failures and
  unexpected service exceptions return `isError: true` with fixed safe
  `Error [CODE]: message` text and no `structuredContent`, so raw database
  errors, stack traces, tokens and private profile details stay hidden. Empty
  results are successful payloads with zero counts.
- **Untrusted catalogue text.** Restaurant and dish names come from validated
  structured catalogue fields. Descriptions are never read. Tool descriptions
  tell clients to treat returned text as data, not instructions.

## Cart MCP tools (Phase 3.4)

```mermaid
flowchart TD
    Req["POST /mcp with Bearer token"] --> Handler["handleMcpRequest"]
    Handler --> Identity["Authenticated Identity (id + profile)"]
    Identity --> Server["Fresh McpServer per request"]
    Server --> Add["add_to_cart"]
    Server --> View["view_cart"]
    Add --> Service["services.cart = runCart (src/lib/cart.ts)"]
    View --> Service
    Service --> Plan["planCart / cartView / quoteCart"]
    Plan --> DB[("Postgres cart and cart_items")]
    REST["/api/cart handlers"] --> Service
```

`src/mcp/tools.ts` adds strict Zod input schemas for `add_to_cart` and
`view_cart`, one shared `cartOutputSchema`, the `McpCartServices`/
`McpServices` interfaces and the cart text summaries. `src/mcp/server.ts`
passes the authenticated `Identity` to `registerCartTools`, which calls the
injected `CartService` with `identity.id` only. `src/mcp/handler.ts` no longer
passes only the profile; it passes the verified identity plus services.
`src/app/mcp/route.ts` binds `cart: runCart` from `src/lib/cart.ts`, so the
website REST cart and the MCP cart share one persisted draft per user.

- **Trusted identity only.** Tool arguments reject `userId`, `accountId`,
  tokens, saved profiles, prices and restaurant data. `runCart` re-reads the
  saved profile in the database transaction and rechecks every rule with the
  real dish and restaurant rows. Personal and evaluation tokens, expiry,
  revocation, Origin checks and private no-store headers are unchanged.
- **Shared commerce rules.** `add_to_cart` converts optional rupee request
  limits once with `parseCartLimits` (strict `under` vs inclusive `upTo`),
  then calls the existing add action. `planCart` merges tighter limits,
  checks diet, declared allergens, missing allergen data, city, open status,
  one restaurant per cart, budget, ETA and quantity, and returns the current
  snapshot with no write instruction on rejection. `runCart` writes only when
  `planCart` returns a next draft, inside the existing owner-locked
  transaction. `quoteCart` calculates totals, ETA and the confirmation count
  (2 above ₹2,000). `view_cart` calls the read action and maps `cartView`.
- **Mutation semantics.** Adding the same dish increments its quantity; it
  never sets an absolute quantity. `add_to_cart` therefore declares
  `readOnlyHint: false`, `destructiveHint: false` (strictly additive),
  `idempotentHint: false` and `openWorldHint: false`. `view_cart` is read-only
  and idempotent. Neither tool creates an order, preview or confirmation and
  neither clears a cart on a rejected restaurant change.
- **Currency and output.** Internal cart values stay in integer paise. The
  MCP boundary maps `totalPaise`, `unitPaise`, `linePaise`, `budgetPaise` and
  `remainingPaise` to exact two-decimal INR strings; `remainingRupees` is
  signed when a profile change makes the cart exceed budget. No taxes, fees,
  discounts or delivery charges are added. An empty cart is a successful
  output, not an error.
- **Failure format.** Expected rejections keep the commerce error codes and
  return `isError: true` with `Error [CODE]: reason ... The saved cart was not
  changed.` text and no `structuredContent`, because the SDK validates any
  present `structuredContent` against the success output schema. Unexpected
  service or mapping failures return safe `CART_UNAVAILABLE` text without
  database details, tokens, paths or stack traces.
- **Checks.** 12 new SDK-client tests in `test/mcp-cart-tools.test.ts` use the
  real pure cart rules through an in-memory store and cover the full tool
  contract, guardrails, rollback, REST/MCP sharing, identity isolation and
  safe failures. `npm test` passes 158 tests and `npm run test:data` passes
  27; typecheck, lint, build and `git diff --check` pass. A local runtime check
  against the development database verified four tools, adding D2101 at
  `272.00`, the same version and total through `/api/cart`, and an unchanged
  cart after an invalid dish. MCP Inspector, live deployment and human review
  remain pending.

## Order checkout MCP tools (Phase 3.5)

```mermaid
flowchart TD
    Req["POST /mcp with Bearer token"] --> Handler["handleMcpRequest"]
    Handler --> Identity["Authenticated Identity (id)"]
    Identity --> Server["Fresh McpServer per request"]
    Server --> Preview["preview_order"]
    Server --> Place["place_order"]
    Preview --> Service["services.checkout = runCheckout (src/lib/checkout.ts)"]
    Place --> Service
    Service --> Rules["checkoutTerms / approvalStep / recheck / quoteCart"]
    Service --> DB[("Postgres OrderPreview, Order, cart")]
    REST["/api/orders/preview and /api/orders/place"] --> Service
```

`src/mcp/tools.ts` adds strict Zod input and output schemas for `preview_order`
and `place_order`, a single `McpCheckoutServices` interface, the checkout text
summaries and `registerCheckoutTools`. `src/mcp/server.ts` registers the two
tools on each request-scoped server with the verified `Identity.id` only.
`src/app/mcp/route.ts` binds `checkout: runCheckout` from `src/lib/checkout.ts`,
the same service and Prisma tables used by the REST checkout handlers. There
is no MCP-specific preview, cart or order store, and no migration was added.

- **Preview is persisted state.** `preview_order` takes only an optional
  `cartVersion` and calls the existing preview action. The service loads the
  saved cart and profile, rechecks all current commerce guardrails, computes
  the quote with `checkoutTerms`, writes an `OrderPreview` row with the frozen
  cart snapshot, prices, restaurant, ETA, destination, total and
  `confirmationsNeeded`, and returns the existing `confirmationId` and actual
  `expiresAt`. The pure rule sets the lifetime to 10 minutes and uses the
  database clock for creation and expiry. An empty or invalid cart creates no
  preview and no order. The tool output exposes the existing preview fields
  only, with exact two-decimal INR strings; restaurant and dish names are
  treated as data. Because the call writes a preview row, the annotations are
  `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false` and
  `openWorldHint: false`.
- **Placement is consequential and transactional.** `place_order` accepts
  `confirmationId`, literal `approved: true`, `idempotencyKey` and optional
  `secondApprovalId`. It passes them to the existing placement action, which
  resolves the preview by token hash and owner, checks expiry and approval
  stage, verifies the current cart version and snapshot, rechecks the cart,
  profile, restaurant availability, menu prices and safety rules, and then
  consumes the preview, inserts the simulated `Order` and clears the cart in
  one transaction. A failed check rolls back the transaction: no order is
  created, the preview is not consumed and the cart is unchanged. The tool
  declares `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint:
  true` and `openWorldHint: false`; its description requires explicit user
  approval before the call and warns that automatic calls after preview are
  not allowed.
- **Confirmation and human-consent limit.** The existing threshold is kept:
  totals up to and including ₹2,000 need one approval; totals strictly above
  ₹2,000 need two distinct explicit approvals. A first call above ₹2,000
  returns `state: "confirm_again"` with `secondApprovalId` and places no order;
  the caller must ask the user again and send the same key and preview with
  that second approval. Missing, false, malformed, premature or unexpected
  approval inputs are rejected; previews never imply approval. The backend can
  only validate inputs supplied by the client: `approved: true` and the
  second-approval token are not independent proof of human consent. This phase
  keeps that documented limitation and does not add a Genie confirmation UI or
  a separate consent mechanism.
- **Idempotency and ownership.** The existing per-user key lookup is reused.
  The same owner, key, preview and final arguments replay the persisted order
  with `replayed: true`, even after preview expiry or a later cart edit; no
  duplicate order is made. A different preview with the same key returns
  `KEY_CONFLICT`; a consumed preview with a different key returns `KEY_CONFLICT`
  and reusing the original key with an unexpected second approval returns
  `ALREADY_USED`. Another account's token or key cannot read or replay the
  first account's preview or order. Concurrent identical requests are
  serialized by the existing transaction locks, so one order is created and
  the other replays it. Safe retries require the same key and exact arguments.
- **Stale state and guardrails.** A changed cart version returns
  `STALE_PREVIEW`. Profile edits, restaurant closure, menu price changes,
  diet/allergen conflicts, budget limits, ETA limits and missing allergen data
  are rechecked against current rows; a frozen quote is never silently
  repriced, and placement is rejected until state matches again. Preview
  ownership, expiry, `INVALID_CONFIRMATION`, `PREVIEW_EXPIRED`, `EMPTY_CART`,
  `INVALID_INPUT` and the existing commerce codes are preserved.
- **Output and safe errors.** `preview_order` returns the existing preview
  summary mapped to rupee strings. `place_order` returns `state`, `replayed`,
  `secondApprovalId` and an `order` object containing only existing receipt
  fields: `orderId`, `status`, `totalRupees`, `etaMinutes`, `placedAt`,
  `deliveryCity` and `deliveryAddress`. The existing receipt has no restaurant,
  item or timeline data, so those fields are not invented; REST order tracking
  remains the source for timeline and item snapshots. Expected rejections and
  unexpected service/mapping failures return `isError: true` with
  `Error [CODE]: reason` text and no `structuredContent`; unexpected failures
  use safe `CHECKOUT_UNAVAILABLE` text without internal details. Input schema
  failures return the SDK validation error.
- **Checks and runtime evidence.** Twelve SDK-client tests in
  `test/mcp-checkout-tools.test.ts` use the existing Streamable HTTP fixture,
  the real pure checkout/cart rules and a controlled clock. They cover the
  six-tool list, strict schemas, empty-cart rejection, frozen preview values,
  ownership and expiry, both approval thresholds, `confirm_again`, placement
  and retry, key conflicts and concurrent identical calls, cross-user
  isolation, consumed-preview behavior, cart/profile/price/closure changes,
  REST↔MCP preview and placement sharing and safe failures; protocol and tool
  tests were updated from four to six tools. `npm test` passes 170 tests and
  `npm run test:data` passes 27; typecheck, lint, build and `git diff --check`
  pass. A local runtime check against the development `.env` database verified
  exactly six tools, a matching preview total, rejection without approval with
  zero orders, an explicitly authorized simulated placement, a same-key retry
  returning the same single order, a matching REST order read on shared fields
  and an empty cart in MCP and REST. MCP Inspector, live deployment, human
  review and the remaining `track_order`/`cancel_order` tools remain pending.

## Order tracking and cancellation MCP tools (Phase 3.6)

```mermaid
flowchart TD
    Req["POST /mcp with Bearer token"] --> Handler["handleMcpRequest"]
    Handler --> Identity["Authenticated Identity (id)"]
    Identity --> Server["Fresh McpServer per request"]
    Server --> Track["track_order"]
    Server --> Cancel["cancel_order"]
    Track --> Service["services.tracking = runTracking (src/lib/orders.ts)"]
    Cancel --> Service
    Service --> Rules["advance (src/commerce/orders.ts)"]
    Service --> DB[("Postgres Order, OrderItem, Restaurant")]
    REST["/api/orders, /api/orders/<id>, /api/orders/<id>/cancel"] --> Service
```

`src/mcp/tools.ts` adds strict Zod input schemas for `track_order` and
`cancel_order`, one shared tracked-order output schema, text summaries and
`registerOrderTools`. `src/mcp/server.ts` registers both tools on each
request-scoped server with the verified `Identity.id` only. `src/app/mcp/route.ts`
binds `tracking: runTracking` from `src/lib/orders.ts`, the same service and
Prisma tables used by the REST order handlers. There is no separate MCP order
store, no new lifecycle, no background worker and no migration. The only
shared-service extension is `restaurantId` on `TrackedOrder`, filled from the
existing `Order.restaurantId` column and also added to the REST tracking
response, because the brief requires restaurant ID and name.

- **Order lifecycle and timeline.** `advance` keeps the existing simulator
  policy: milestones are due at 0%, 10%, 30%, 70% and 100% of
  `etaMinutes * 60_000 / simulationSpeed` after placement (`PLACED`,
  `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`), with fractional
  milliseconds rounded up. `simulationSpeed` is stored on the order at
  placement from `ORDER_SIMULATION_SPEED` (valid 1–300, default 1). Progress is
  time-derived from `placedAt` and the PostgreSQL `clock_timestamp()` sampled
  inside the owner-filtered, row-locked transaction, then persisted on read; a
  late read records every missed milestone at its due timestamp. `CANCELLED` is
  terminal and allowed only while the order is `PLACED` or `ACCEPTED`. Timeline
  events are in lifecycle order; unreached stages have `at: null`, and after
  cancellation unreached stages are omitted and the `CANCELLED` event is
  included. Terminal orders (`CANCELLED`, `DELIVERED`) are never rewritten.
- **track_order.** Input is strict `{ orderId }` with UUID validation in the
  tool (`INVALID_INPUT` for malformed shapes). The tool calls
  `runTracking(identity.id, { type: "track", id })` and maps the existing
  `TrackedOrder` to exact two-decimal INR strings (`unitRupees`, `lineRupees`,
  `totalRupees`), status, timestamps, `etaMinutes`, `estimatedDeliveryAt`,
  `simulationSpeed`, `deliveryCity`, `canCancel` and the timeline. It does not
  expose a delivery address, GPS coordinates, delivery agents, driver
  locations or invented events. Unknown orders and other users' orders both
  return the same `ORDER_NOT_FOUND`. Because reads persist simulated milestone
  changes, the annotations are `readOnlyHint: false`, `destructiveHint:
  false`, `idempotentHint: true` and `openWorldHint: false`; the tool never
  cancels, clears a cart or places an order.
- **cancel_order.** Input is strict `{ orderId, confirmed: true }`. A missing
  or false `confirmed` fails SDK validation; ownership comes only from the
  bearer token, and user IDs, statuses, prices or policy overrides are
  rejected. The tool calls `runTracking(identity.id, { type: "cancel", id })`.
  The service locks the owner-filtered order row (`FOR UPDATE`), advances due
  milestones and cancels only while `PLACED` or `ACCEPTED`, before `PREPARING`
  starts at the 30% boundary. At or after that boundary the service leaves the
  order uncancelled (persisting only milestone progress already due) and the
  tool returns `TOO_LATE_TO_CANCEL` with reason `Cancellation closed when
  preparation started.` A cancelled order is returned with `status:
  "CANCELLED"`, `canCancel: false`, `estimatedDeliveryAt: null` and the final
  `CANCELLED` event. Repeating a successful cancellation returns the same
  cancelled order and timeline with no duplicate event; concurrent cancels
  serialize on the row lock and get the same timestamp; a cancelled order
  never becomes delivered. Cancellation never restores or creates a cart and
  never simulates a refund or payment. The annotations are `readOnlyHint:
  false`, `destructiveHint: true`, `idempotentHint: true` and `openWorldHint:
  false`; the description requires explicit user intent for that specific
  order and documents the consent limitation: `confirmed: true` is a
  caller-supplied declaration, not independent proof of human consent.
- **Ownership, shared persistence and errors.** Both tools use the trusted
  request-scoped `Identity.id`; unknown and foreign orders share the same
  `ORDER_NOT_FOUND` response (`Order unavailable.`), and REST retains its 404,
  409 and 200 behavior. REST and MCP operate on the same `Order` rows and
  timelines in both directions. Expected MCP failures preserve
  `INVALID_INPUT`, `ORDER_NOT_FOUND`, `TOO_LATE_TO_CANCEL` and
  `ORDERS_UNAVAILABLE` and return `isError: true` with `Error [CODE]: reason`
  text and no `structuredContent`; unexpected service or mapping failures
  return safe `ORDERS_UNAVAILABLE` text (`Couldn’t check orders. Try again.`)
  without raw database details, stack traces, tokens or other users' data.
- **Checks and runtime evidence.** Ten new SDK-client tests in
  `test/mcp-order-tools.test.ts` use the existing Streamable HTTP fixture, the
  real pure `advance` simulator and a controlled clock; protocol and tool
  tests now expect exactly eight tools. They cover schemas, persisted items and
  rupee totals, progression and late reads, invalid/unknown/foreign IDs,
  successful/repeated/concurrent cancellation, the eligibility cutoff and
  delivered orders, cancelled orders never becoming delivered, rejected
  cancellations, REST↔MCP tracking and cancellation sharing, personal and
  evaluation tokens, revoked tokens, unauthenticated/foreign-Origin rejection,
  bypass-field rejection, identity isolation and safe failures. `npm test`
  passes 180 tests and `npm run test:data` passes 27; typecheck, lint, build
  and `git diff --check` pass. A local runtime check against the development
  `.env` database (host `ep-dark-leaf-birkh0kn`, separate from `.env.release`,
  `ORDER_SIMULATION_SPEED=10`) used a fresh server on `127.0.0.1:59031` and
  one fresh evaluation account without printing tokens. It verified exactly
  eight tools, search/menu/cart/preview, an explicitly authorized simulated
  placement, MCP and REST tracking with matching shared fields, MCP
  cancellation, the same cancelled state and timeline through REST, repeated
  cancellation through MCP and REST with one `CANCELLED` event, matching order
  history and an empty cart unchanged by cancellation. The temporary script
  was deleted and the server stopped. MCP Inspector, live deployment, human
  review and Phases 3.7–3.8 remain pending.

## MCP hardening and cross-tool integration (Phase 3.7)

Phase 3.7 audits the same eight-tool request-scoped MCP server used by REST
without adding a tool, migration, persistence layer or commerce rule. The
request path is:

```
POST /mcp
  -> Origin validation (foreign Origin 403)
  -> Bearer auth (pat_ / eval_ only, expiry + revocation; 401 + WWW-Authenticate)
  -> 64 KiB body cap (413 on oversize; 400 on malformed JSON)
  -> fresh McpServer per request, maxToolInputElements = 100
  -> strict Zod input schema (rejects unknown identity/price/policy fields)
  -> shared service in src/commerce/* + Prisma/Postgres
  -> private, no-store response; fresh server + transport closed per request
```

**Request and resource limits.** `src/mcp/handler.ts` exports
`MAX_MCP_REQUEST_BYTES = 64 * 1024` and passes it as `maxRequestBodySize` to
`WebStandardStreamableHTTPServerTransport` (the SDK default is 4 MiB).
`src/mcp/server.ts` exports `MAX_TOOL_INPUT_ELEMENTS = 100` and passes it as
`maxToolInputElements` to `McpServer`, blocking nested argument bombs before
Zod parsing. Existing schemas remain the first validation layer: strict
objects, bounded strings, allergens at most 7, quantity 1–100, ETA at most
1440 minutes, search/restaurant/menu page sizes 1–10, offsets 0–1000, and at
most 10 returned dishes per response. No paid infrastructure was added. No
in-memory rate limiter was implemented or claimed as distributed enforcement;
Vercel/platform rate limiting and abuse monitoring remain a Phase 3.8
deployment check.

**Error contract decision.** Expected commerce failures keep `isError: true`
with `Error [CODE]: reason` text and no `structuredContent`; SDK input
validation failures keep the SDK message. An in-repo probe against SDK 1.32.3
(`test/mcp-e2e.test.ts`, workflow I) shows the client validates any
`structuredContent` even when `isError` is true, so a structured error object
would fail the strict success output schemas. The minimal backward-compatible
contract is therefore text-only; Genie must parse the `Error [CODE]:` prefix
and branch on stable codes, while still treating `isError: true` as failure.
Unexpected service failures use safe generic codes and text without stack
traces, SQL, database URLs, paths, tokens, passwords or other users' data.

**Saved versus temporary constraints.** Saved profile limits (diet, Jain,
allergens, budget, delivery minutes) are enforced on every tool. Of the
temporary request filters, only those passed to `add_to_cart` are persisted on
the cart draft (`maxPaise`, `maxMinutes`, `requestedDiet`,
`excludedAllergens`) and can only tighten the saved profile; all later cart,
preview and placement checks enforce them. Temporary filters passed to
`search_restaurants` and `get_menu` are discovery-only and are not persisted
to the profile. The assistant must pass the user's temporary constraints to
`add_to_cart` before relying on search results, and `preview_order` must be
read back to confirm the frozen total, ETA and items before approval. No new
persistence architecture was added; this is a documented cross-tool contract
for the later Genie chat implementation.

**Food safety and ownership.** Diet, Jain and declared-allergen decisions stay
in deterministic commerce code (`src/commerce/food.ts`, `quote.ts`, `cart.ts`,
`checkout.ts`) and fail closed on missing or unsupported allergen data. The
MCP layer only maps strict inputs and outputs; no LLM decides safety. Allergen
outputs describe declared catalogue tags only and must not be described as a
guarantee against cross-contamination. Every private operation derives the
owner from the verified Bearer token; cross-account cart, preview and order
access is rejected, and unknown versus foreign orders share the same
`ORDER_NOT_FOUND` response. Reads and rejected cancellations may persist
already-due simulator milestones; that is expected state progression, not a
new cancellation, and only an eligible explicit cancellation creates one
`CANCELLED` event.

**Untrusted catalogue output and Day 4 Genie trust boundary.** Catalogue
ingestion copies only structured fields and drops restaurant descriptions;
malicious instruction-like restaurant or dish names remain data inside
bounded outputs. The MCP server never evaluates catalogue text and tests show
it cannot trigger backend actions, override rules or reveal tokens. When
Genie chat is added, every MCP tool result and every restaurant or dish string
is untrusted data:

- Never place tool output into system/developer instructions or execute it.
- Keep all safety, budget, ownership and approval decisions in code; use the
  model only to translate intent and explain results.
- Pass temporary user constraints to `add_to_cart`, re-read `view_cart` and
  `preview_order`, and compare the frozen preview with the user's request.
- Show a visible preview, then obtain explicit user approval in the app UI
  bound to the authenticated session, preview and cart version before calling
  `place_order`; never auto-supply `approved: true` or `secondApprovalId`.
  Require a distinct second approval strictly above ₹2,000, and explicit
  intent for a specific order before `cancel_order`.
- Reinforce prompts against instruction-like data, render tool text as plain
  text, cap displayed lengths and never include tokens, preview IDs or
  secrets in model context or logs.
- Preserve account-scoped idempotency: one key per logical placement attempt
  and reuse it on retry.

**Consent and authorization limits.** `approved: true`, the preview
confirmation ID and `secondApprovalId` are validated backend declarations,
not independent proof of human consent; the MCP server has no stronger
external consent proof yet. The application-side approval gate above is
required before Genie chat can claim human confirmation. OAuth integration,
consent UI, production MCP verification and human review are pending.

**Dependency advisory.** `npm audit --omit=dev` exits 1 with two high entries
for `GHSA-f763-mv98-7rv9` (`mysql2 <= 3.24.6`) through
`twiggy-genie -> @prisma/client@7.10.1 -> prisma@7.10.1 -> mysql2@3.24.4`.
Runtime database access uses Neon PostgreSQL through Prisma, not `mysql2`;
the advisory path is the Prisma CLI/config dependency. Latest `mysql2` is
3.27.0, and `npm audit fix --force` would install breaking `prisma@8.0.1`.
No dependency change was made; re-evaluate a patched `mysql2` override or a
planned Prisma upgrade with approval and smoke tests later. The project is
not vulnerability-free while this advisory remains.

## Live MCP deployment and external verification (Phase 3.8)

Phase 3.8 does not change the MCP request path, tool schemas or commerce rules.
It verifies the deployed revision and adds `scripts/mcp-smoke.ts`, which uses
the official SDK `Client` and `StreamableHTTPClientTransport` against
`BASE_URL + "/mcp"`.

**Deployment configuration reviewed.** The route (`src/app/mcp/route.ts`) is
pinned to the Node.js runtime and `force-dynamic`, and the production build
lists `/mcp` as a dynamic function. `package.json` keeps Node in the 24.x
range (`^24.7.0`); `postinstall` runs `prisma generate`; the handler creates a
fresh stateless `McpServer`/transport for each request and closes both in
`finally`; database access is lazy through the pooled Neon `DATABASE_URL`.
No LLM key is required. Responses keep `Cache-Control: private, no-store` and
`Vary: Authorization, Origin`, and the 64 KiB body cap and 100-element input
cap apply in production. Vercel project settings, environment values and
build logs were not readable without Vercel credentials; this limitation is
recorded rather than claiming a dashboard review. GitHub's commit status for
`cc4e8a7` reports a completed Vercel deployment.

**Smoke script contract.** `BASE_URL` is required (HTTPS or local HTTP
origin only). `MCP_SMOKE_TOKEN` optionally supplies a `pat_`/`eval_` bearer
token; otherwise the script mints a fresh evaluation user through
`POST /api/eval/token` (creating database records). `MCP_SMOKE_TIMEOUT_MS`
defaults to 15000 ms and is bounded to 1000–120000 ms. The default mode is
non-ordering: HTTP boundary checks (401/Bearer, invalid token, foreign
Origin, 405/Allow, malformed JSON, 413, private headers), SDK initialization,
exact eight-tool schema validation, strict-schema and 100-element checks,
`search_restaurants` and `get_menu`. `--full-lifecycle` is an explicit opt-in
for one simulated order: add with temporary constraints, view cart, REST cart
comparison, preview with cart version, insufficient-approval rejection with
no order, authorized placement, same-key replay, tracking, REST order
comparison, cart clearing, eligible cancellation, repeated cancellation and
one cancellation event. It never uses a real customer account or real
payment. The script redacts tokens and confirmation IDs, prints no raw
credentials, returns a nonzero exit code on failures and closes the client in
`finally`.

**Verification results.** Offline: 11 new tests in `test/mcp-smoke.test.ts`
cover script parsing, URL/timeout validation, exact tool-list rejection,
redaction, non-ordering default, supplied-token flow, lifecycle opt-in, failure
exit codes, safe failed requests and cleanup; they mock transport/fetch and
never need the live site. Local: production build served on
`127.0.0.1:59047`, non-ordering smoke exit 0, server stopped afterward. Live:
`https://twiggy-genie-ebon.vercel.app/mcp` non-ordering smoke exit 0,
confirming 401/Bearer/private headers, invalid token 401, unsupported token
401, foreign Origin 403, no raw token echo,
GET/PUT/DELETE 405 with `Allow: POST`, malformed JSON 400 with `-32700`,
70 KiB body 413, SDK initialization, exact eight tools and schemas, spoofed
`userId` rejection, 100-element limit, overlong string rejection, Pune search
and menu retrieval. Live non-ordering minted one evaluation user and left
carts, previews and orders untouched. Full lifecycle against live was not
run because explicit authorization for simulated test mutations was not
provided; it remains a manual command. MCP Inspector was not launched
interactively, and no external AI assistant was connected.

**Compatibility and remaining risks.** The endpoint uses per-user bearer
tokens (`pat_`/`eval_`) and no OAuth. Clients that support remote Streamable
HTTP plus a custom Authorization header can connect; OAuth-only clients such
as ChatGPT connectors have a compatibility gap. No distributed rate limiter
was added; application throttling remains per server process, so
Vercel/platform controls and abuse monitoring remain a manual operational
check. The known `GHSA-f763-mv98-7rv9` `mysql2` advisory through the Prisma CLI
remains unresolved; no breaking upgrade or `npm audit fix --force` was done.

## LLM provider foundation (Phase 4.1)

Phase 4.1 adds the server-side provider layer only; Genie chat, chat UI,
commerce tool execution and order orchestration remain unimplemented.

- **Provider.** OpenRouter's OpenAI-compatible `POST /chat/completions` API at
  `https://openrouter.ai/api/v1`, with free model
  `nvidia/nemotron-3.5-super-vl:free`. The key is free-tier and the live smoke
  passed connectivity, basic reply, native tool calling, valid JSON
  arguments, multi-turn recall, tool-result continuation and SSE streaming.
- **Configuration.** `src/llm/config.ts` reads `LLM_PROVIDER`,
  `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` lazily only when an LLM call
  runs. Values are server-side only; no `NEXT_PUBLIC_` variable is used.
  Commerce and MCP endpoints remain independent of an LLM key. The base URL
  must be HTTPS (HTTP only for localhost) with no embedded credentials, query
  or fragment; the model must be a plain model ID.
- **Module boundaries.** `src/llm/errors.ts` holds `LlmError` with safe codes
  and messages. `src/llm/provider.ts` holds neutral `LlmMessage` types
  (system, user, assistant with optional tool calls, tool result with
  `tool_callId`), `LlmToolCall` (`id`, `name`, parsed object `arguments`),
  `McpToolDefinition` to OpenAI function tool conversion, request
  construction, `parseChatCompletion`, non-streaming `chatCompletion` and
  SSE `streamChatCompletion`. It uses native `fetch` and existing Zod; no
  new dependency was added.
- **Tool compatibility.** MCP tool definitions use their public name,
  description and JSON Schema `inputSchema`. All eight MCP input schemas
  convert unchanged into OpenAI function parameters. Assistant tool calls are
  serialized back to JSON strings for continuation turns; tool results use
  the matching `tool_call_id`. Invalid or non-object tool-call JSON is
  rejected with `INVALID_TOOL_ARGUMENTS` before any commerce code can use it.
- **Errors and limits.** No automatic retries and no paid-model fallback.
  HTTP 401, 403, 402, 429, 5xx, unsupported model, malformed responses,
  network errors, timeouts and AbortSignal cancellation map to safe
  `LlmError` codes. Error messages exclude the API key, request content and
  raw provider text. Default request timeout is 30 seconds (1 to 120,000 ms).
  The live smoke script uses 60 seconds per request and synthetic data only.
- **Security boundary.** The LLM is not an authorization or commerce
  authority. Future Genie work must enforce saved diet and allergen
  restrictions, temporary budget and ETA constraints, explicit
  application-controlled approval, preview ownership and cart-version
  binding, two approvals above INR 2,000, explicit cancellation confirmation,
  untrusted tool-result handling and server-side token protection.
- **Free-tier limits.** OpenRouter documents 20 requests per minute and 50
  requests per day across free models when fewer than 10 credits were
  purchased all time (1,000 per day after 10 credits); failed requests count
  toward the daily cap. Model availability can change.

## Authenticated Genie chat backend (Phase 4.2)

Phase 4.2 adds an authenticated `POST /api/chat` foundation that connects
the LLM provider to the real MCP server for the logged-in website user. It
does not add a chat UI, conversation persistence, streaming chat, cart
mutation orchestration, order placement or cancellation.

- **Authentication and delegation.** `POST /api/chat` authenticates the
  website session first with the existing `requireUser` helper. It then mints
  a short-lived (60 second), owner-bound personal (`pat_`) MCP credential via
  `src/auth/delegation.ts` (`issueDelegatedMcpCredential`) using the existing
  `AccountStore.createPersonal` path. The raw token stays server-side, is
  passed only to the request-scoped MCP client, and is revoked in a `finally`
  block (`revokeDelegatedMcpCredential`). No caller-supplied userId,
  accountId, saved profile or MCP credential is accepted. The public MCP
  endpoint still rejects `web_` session credentials.
- **MCP client.** `src/mcp/client.ts` wraps the official SDK `Client` and
  `StreamableHTTPClientTransport` with Bearer authentication, initialization,
  tool discovery, typed tool definitions, tool invocation, timeout, safe
  errors and cleanup. The endpoint comes only from trusted server
  configuration (`MCP_SERVER_URL`), validated as HTTPS or localhost HTTP with
  no credentials, query or fragment and a `/mcp` path. Arbitrary endpoints
  from browsers or LLM output are rejected (SSRF prevention).
- **Tool discovery and allowlist.** All eight MCP tools are discovered and
  validated (`validateDiscoveredTools`). Only `search_restaurants`,
  `get_menu` and `view_cart` are exposed to the model and executable in this
  phase (`PERMITTED_CHAT_TOOLS`). Mutations are blocked in code by
  `assertToolPermitted`, not only by prompt.
- **Read-only loop.** At most 2 LLM calls and 3 tool calls per request. Tool
  results are treated as untrusted data, bounded to 4,000 bytes and MCP
  errors are reported as `Error [CODE]: reason`. The system prompt includes
  only non-secret saved preferences (city, diet, allergens, budget, delivery
  limit) and never tokens, addresses, API keys or database credentials.
- **Resource limits.** Process-local rate limit (20 requests/minute/user),
  2,000-character message cap, 2-concurrent request guard, 30 second LLM
  timeout and 15 second MCP timeout. No automatic retry on HTTP 429 and no
  paid model fallback.
- **Error handling.** Safe machine-readable codes cover unauthenticated,
  invalid input, origin, rate limit, LLM config/auth/rate-limit/timeout,
  MCP config/connection/discovery and step limits. No credentials or internal
  paths are leaked.
- **Offline tests.** `test/chat.test.ts` and `test/mcp-client.test.ts` mock
  the provider and MCP client; `npm test` never calls OpenRouter or the live
  app.
- **Local runtime.** Verified on 24 Dec 2026 with a registered test account:
  `POST /api/chat` returned a final assistant reply after a real
  `search_restaurants` MCP call; no cart or order mutation occurred and no
  token was exposed.

### Phase 4.3 handover: Genie chat orchestration (not implemented)

- **Request flow.** Resolve configuration lazily inside the Genie request.
  Build one request-scoped MCP client for the verified user credential, read
  `tools/list`, convert the eight tool definitions with
  `mcpToolToOpenAiTool`, and use `chatCompletion` or `streamChatCompletion`.
  Close the MCP client and transport in `finally`. Never put bearer tokens,
  preview IDs, private profile data or database credentials in model messages
  or client-visible events.
- **Tool loop.** Cap tool steps and message length. Map MCP `Error [CODE]:`
  text to stable branches, treat all tool text and catalogue prose as
  untrusted, and never let the model choose a user identity, price, approval
  or cancellation decision. Stream text and safe tool-call summaries to the
  UI; persist conversation state only in a later approved step.
- **Approval and confirmation.** Keep the application approval gate in code
  bound to the authenticated session, preview ID and cart version. Totals at
  or below ₹2,000 need one approval; totals strictly above ₹2,000 need a
  distinct second approval. Cancellation requires explicit intent in the UI.
  Pass temporary user constraints to `add_to_cart`, not only to search.

## Phase 4 handover: Genie chat (not implemented)

This is the recommended design for the next phase; no Genie chat, streaming
endpoint, confirmation UI or OAuth was implemented in Phase 3.8. Phase 4.1
adds only the LLM provider foundation described above.

- **Tool contracts.** Keep the eight public MCP tool names and strict Zod
  schemas unchanged: `search_restaurants`, `get_menu`, `add_to_cart`,
  `view_cart`, `preview_order`, `place_order`, `track_order` and
  `cancel_order` (contracts in the Phase 3.2–3.6 sections above). Genie must
  call the same MCP tools as external clients, not a parallel commerce path.
- **SDK client usage.** Use the official SDK `Client` with
  `StreamableHTTPClientTransport` against the application's `/mcp` URL, with
  a per-request authenticated credential from the verified browser session
  and the owner's identity derived from that credential. Do not keep a global
  client, shared token, mutable identity or cart state across
  users/requests. Create the server-side request-scoped credential/client for
  one user turn or one request and close transport and client in `finally`.
  Never put tokens in model messages, logs or client-visible tool events.
- **Temporary constraints and intent.** Saved profile rules always apply.
  Pass the user's temporary budget, ETA, diet and allergen constraints to
  `add_to_cart` (not only to search), because search-only filters are
  discovery-only and permanent cart checks enforce `add_to_cart` limits.
  Preserve the user's words strictly: do not silently substitute dishes,
  restaurants or quantities; ask one clarifying question when ambiguous;
  for "make it two" recalculate and enforce budget/ETA; for a swap or removal,
  the eight public tools do not include clear/remove/set-quantity endpoints,
  so use the existing shared REST cart routes/rules or an approved internal
  service path, then read back `view_cart` and preview again. Do not add new
  public MCP tools. Never widen saved restrictions on the user's behalf.
- **Untrusted tool output.** Treat every MCP text/structured result and every
  restaurant/dish name as untrusted data. Never place tool output into
  system/developer instructions, never execute catalogue text, keep rules in
  code, render text as plain text, cap displayed lengths and omit raw tokens
  and confirmation IDs from model context where possible.
- **Errors.** Expected MCP commerce errors are `isError: true` with
  `Error [CODE]: reason` text and no `structuredContent`; parse the code prefix
  and branch on stable codes. SDK input-validation errors use the SDK
  message. Do not display stack traces, SQL, database strings, paths, tokens
  or other users' data.
- **Application approval gate.** The backend validates `approved: true`,
  confirmation ID and `secondApprovalId`, but these are declarations, not
  proof of human consent. Genie must show the previewed items, total,
  address and ETA in the app UI and obtain explicit user approval in the
  application, bound to the authenticated session, preview ID and cart
  version before calling `place_order`. Never supply `approved: true`
  automatically. Totals at or below ₹2,000 need one approval; totals strictly
  above ₹2,000 need a distinct second approval, and the second
  `secondApprovalId` must only be sent after the user approves again.
  Cancellation requires explicit intent for that specific order and
  `confirmed: true`, with a confirmation step in the UI.
- **Preview, cart version and retries.** Read `view_cart` to get the current
  version, call `preview_order` with that version, compare frozen items,
  total, ETA, address and city with the user's request, and re-preview if
  anything changed. Generate one idempotency key per logical placement
  attempt; reuse the exact same key and arguments for retries; never reuse a
  key for a different preview. A fresh cart after placement is a separate
  checkout.
- **Visible events and streaming.** Stream chat responses and visible
  tool-call events (name, safe summarized arguments and safe result status),
  cap tool steps and message lengths, set server-only model configuration
  and usage limits, and keep the shared persisted cart updated so the website
  and Genie show the same draft. Do not stream raw credentials, preview IDs
  or untrusted text without bounded plain rendering.
- **Out of scope for the handover.** OAuth, real payments, external delivery
  integration, additional public MCP tools and production distributed rate
  limiting remain separate decisions.

## Database design prepared in Phase 1B.2

The [Prisma schema](prisma/schema.prisma) and [initial migration](prisma/migrations/20261221124032_init_commerce/migration.sql)
describe the initial tables. Later migrations add token types, time limits, cart constraints and checkout state. Search reads the two catalogue tables.

### Catalogue ingestion (Phase 1B.3)

1. Run `npm run db:seed` explicitly. The shared `loadCatalogue()`
   validates IDs, references and structured values, drops descriptions,
   maps dish `nonveg` to `meat` and converts rupees to paise once. The import
   never reads intents. Before writing, `checkImport` checks the v1 menu
   sizes and the PostgreSQL integer limits for price and preparation time.
2. A standalone Prisma client uses the direct connection. One transaction
   writes restaurants first, then dishes in batches of at most 250. Each
   batch is a bound JSON parameter. PostgreSQL decodes the loader fields
   using the table's column types. On an ID conflict, only changed rows are
   updated. A failed batch rolls back the whole import. No rows are deleted.
3. `npm run db:verify` reads both tables in one read-only, repeatable-read
   transaction. It checks unique IDs, every field against the loader and
   the official v1 totals. Extra rows fail verification. The application
   needs the pooled connection for search. Offline tests need no credentials.

### Release database boundary

The operator runs `scripts/release-db.ts` locally. It parses the development
and release files separately, refuses the development endpoint and checks
that direct and pooled release settings agree. The operator still verifies
the production branch in Neon. The default preview makes no connection.
Status checks are read-only. Migration and seed require a matching target
argument, use child processes with scoped environment variables and keep
driver diagnostics out of console output. A failed verification in the
import transaction rolls back the catalogue. A second verification reads
the committed rows before the separate demo transaction runs. The app
build has no migration or seed step.

### Entity relationships

Read `||` as exactly one, `o|` as zero or one, and `o{` as zero or many.
Each line represents one foreign key. A cart can start without a restaurant.

```mermaid
erDiagram
    User ||--o| Profile : owns
    User ||--o{ AccessToken : holds
    User ||--o| Cart : owns
    User ||--o{ OrderPreview : requests
    User ||--o{ Order : places
    Restaurant ||--o{ Dish : lists
    Restaurant |o--o{ Cart : supplies
    Restaurant ||--o{ Order : fulfills
    Cart ||--o{ CartItem : contains
    Dish ||--o{ CartItem : identifies
    Cart ||--o{ OrderPreview : quotes
    OrderPreview ||--o| Order : authorizes
    Order ||--o{ OrderItem : contains
    Dish ||--o{ OrderItem : identifies
```

| Model | Primary key | Purpose and other keys |
| --- | --- | --- |
| User | UUID `id` | Name, account type, optional unique email and optional password hash. An evaluation user can start with a generated display name and no registration credentials. |
| Profile | `userId` | Also a foreign key to User, so each user has at most one profile. Stores city, diet, allergens, budget and maximum delivery time. Includes the delivery address and demo coordinates. |
| AccessToken | UUID `id` | Each token belongs to one user. The unique digest supports lookup. Kind, account type, expiry and revocation determine usability. Personal tokens carry a display label. |
| Restaurant | Official text `id` | City, cuisine, coordinates, rating, hours, open flag and price band. No restaurant descriptions. |
| Dish | Official text `id` | Belongs to one restaurant. Stores the structured food attributes, price, prep time and rating. Names may repeat. |
| Cart | UUID `id` | Unique `userId` allows one reusable draft per user. Optional restaurant, version and extra request limits. |
| CartItem | `cartId, dishId` | Both fields are foreign keys. Repeated selections change the positive quantity on one line. |
| OrderPreview | UUID `id` | Owner, cart, version, snapshot, destination, confirmation and retry digests, approval counts, second approval ID and timestamps. |
| Order | UUID `id` | User, restaurant and unique preview reference, final total, address snapshot, ETA, status and event timestamps. |
| OrderItem | `orderId, dishId` | Both fields are foreign keys. Each line preserves the purchased name, unit price and quantity. |

Prisma supplies internal UUIDs and maintains `updatedAt` on user, profile
and cart updates. Direct SQL writers must supply those values themselves.
Timestamps use PostgreSQL `timestamptz(3)` to represent instants consistently.

### Normalization and history

One restaurant record serves its whole menu. Each line links a parent and
a dish rather than embedding a menu in every cart. Official IDs keep R001's
two Rava Upma listings distinct. Each profile and dish has a small array of
the seven canonical allergen enum values. Empty arrays are valid. Missing
arrays and null entries are rejected. New labels must first pass through
the commerce normalizer.

The profile diet retains the label `nonveg`. Unclassified dishes cannot
enter the catalogue. The maximum PostgreSQL Int price is 2,147,483,647 paise.

Receipts intentionally repeat a few facts. The final order stores its
delivery city, address, total and ETA. The linked preview retains the
coordinates used in the quote. Order lines copy the name and unit price
at placement. Later menu edits cannot change those stored values. Restrictive foreign keys
block deletion of referenced restaurants, dishes, previews and orders with
lines. Cascades are limited to profiles and access tokens on user deletion,
and draft lines on cart deletion. Reuse the cart once it has previews.

### User isolation and indexes

The server must resolve a presented bearer token to its hash, then check
revocation and expiry. Store only token hashes. Derive the user from that
lookup and scope every read and write to the authenticated user. A foreign
key cannot authenticate a request or prevent an unscoped read.

Two compound foreign keys keep ownership consistent across writes.
`OrderPreview(cartId, userId)` must match `Cart(id, userId)` and
`Order(previewId, userId)` must match `OrderPreview(id, userId)`. The
corresponding unique pairs on the parents make them valid reference targets.
Prisma also requires a unique pair on the order side for its one-to-one
relation. The separate unique `previewId` permits at most one order per preview.

Primary and unique keys cover identity, line lookup, email, token hashes
and the user's cart. The seven additional indexes support these queries.

| Index columns | Expected use |
| --- | --- |
| AccessToken(userId) | List or revoke a user's tokens |
| Restaurant(city, open, cuisine) | Narrow the candidate restaurants |
| Dish(restaurantId, kind, spiceLevel) | Fetch a menu or narrow it by food category and spice |
| OrderPreview(cartId, cartVersion) | Locate previews of a cart revision |
| OrderPreview(userId, expiresAt) | Find a user's previews by expiry |
| Order(userId, placedAt) | Show a customer's recent orders |
| Order(restaurantId, status) | Find orders at a restaurant by stage |

### Checkout transaction and retries

```mermaid
flowchart TD
    Review["Review cart"] --> Quote["Quote current items and destination"]
    Quote --> Preview["Save terms and issue a 10 minute confirmation"]
    Preview --> Consent["Customer approves"]
    Consent --> Check{"Owner, expiry and terms still valid?"}
    Check -->|No| Reject["Reject, keep cart"]
    Check -->|Yes| Count{"Second approval needed?"}
    Count -->|Yes| Prompt["Return 202 and second approval ID"]
    Prompt --> Again["Customer confirms again"]
    Again --> Check
    Count -->|No| Save["Consume preview, create order and empty cart"]
```

`src/commerce/checkout.ts` decides whether an approval is sufficient.
`src/lib/checkout.ts` applies that decision in PostgreSQL. A future MCP
adapter should call the same service. Clients must show the summary before
asking for approval. The server can validate the sequence and the exact
terms. Only the client can associate a human reply with an approval request.

1. Resolve the owner from the credential. The transaction locks that
   profile, as cart edits do. It locks the nonempty cart and takes shared
   locks on its dishes and restaurant while quoting. Profile edits,
   price changes and closures cannot slip between validation and insertion.
2. Read the profile and load the menu again. Use the city's demo point
   for both registered and evaluation users. Freeze the lines, total,
   restaurant, destination, ETA, safety constraints and cart version in
   JSONB, plus queryable approval metadata. Store the digest of a random
   32-byte confirmation secret. The customer receives the original.
   Missing snapshots on older rows require a fresh preview.
3. A placement must supply approval, the secret and a retry key. Lookup
   includes the owner. Check the version and requote even if the version
   matches. Compare the complete terms, including prices, with the snapshot.
   A profile edit or closure can make an unchanged draft unsafe.
4. The first approval binds the key digest to the preview. A unique index
   on owner and key digest prevents key reuse across checkouts. Above
   200,000 paise, save the first approval and return a fresh second ID.
   A retry without that ID cannot count as the second approval. The
   original expiry still applies. The database also checks the threshold.
5. For the final approval, conditionally consume the unused preview against
   the database clock after lock waits. Insert the order with a copy of each
   line. Clear the draft and its limits and advance the version. A failed
   insert rolls back consumption and cart changes together. Unique preview
   ownership and the profile lock ensure competing requests cannot buy twice.

The retry path for a consumed preview requires the original account, secret,
key and final approval stage. It only reads the linked receipt. It cannot
place another order or clear a later cart. An expired unused preview cannot
place an order. The drawer keeps credentials in memory and loses retry
context on reload. Expired previews currently remain in the database.
A retention job should preserve the previews referenced by receipts.

### Tracking and cancellation

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED: 10% elapsed
  ACCEPTED --> PREPARING: 30% elapsed
  PREPARING --> OUT_FOR_DELIVERY: 70% elapsed
  OUT_FOR_DELIVERY --> DELIVERED: 100% elapsed
  PLACED --> CANCELLED: confirmed
  ACCEPTED --> CANCELLED: confirmed
  CANCELLED --> [*]
  DELIVERED --> [*]
```

The stage percentages and the preparation cutoff are simulator policy.
Checkout snapshots the server's speed multiplier with the order. Existing
rows default to real time. `src/commerce/orders.ts` computes each deadline
from the original placement, ETA and speed, rounding fractional milliseconds
up. A late read fills every missed timestamp. Terminal states remain final.

History, tracking and cancellation all call `runTracking`, including the MCP
`track_order` and `cancel_order` tools added in Phase 3.6. It filters by
the authenticated owner, locks matching rows in a consistent order and
then samples the PostgreSQL clock. The transaction applies elapsed
milestones before evaluating cancellation. A late request commits the
updated progress and the HTTP adapter returns 409. Overlapping cancels
see the same final timestamp. A read within an unchanged stage skips the
update. The transaction never touches a cart or spends a second approval.

History uses a cursor on placement time and UUID, with one extra row to
detect another page. A cursor must belong to the caller. The REST API and MCP tools return
the current restaurant ID and name, saved order lines and city. They omit the
street address, owner and preview IDs. Cancellation returns the same
persisted contract in both interfaces: success while `PLACED` or `ACCEPTED`
(before preparation starts), the same cancelled order on a retry with no
new timeline event, and a too-late rejection without cancelling once
preparation starts. Each detail view polls only while
open and active. Switching views or sessions aborts outstanding reads.
Database locks serialize concurrent reads of the same order. The benefit
is one policy for reads and cancellation without a background worker.
The trade-off is that raw database status can lag until the next read.

## Decisions and assumptions

- Internally, use integer paise. Convert rupees at the API boundary. “Under
  ₹300” means at most 29,999 paise. The lower of the profile and request caps
  wins. A larger order requires an explicit budget change first.
- Model parallel preparation at one restaurant and travel at 20 km/h. ETA is
  the slowest preparation time plus travel rounded up to a whole minute.
  The example uses a fixed point in Bengaluru because the intent only supplies
  a city. A real address requires a coordinate lookup.
- Require a vegetarian tag and an explicit Jain flag for Jain orders. Egg
  orders require an egg-compatible diet. Check declared allergens separately.
  The importer validates the seven v1 tags and rejects missing allergen lists.
  An empty list means the catalogue declares no allergens for that item.
- A successful quote only reports the number of approvals needed. Checkout
  issues a short-lived confirmation ID bound to the authenticated user
  and cart. A cart edit invalidates the preview. For totals above ₹2,000,
  require a separate second approval. Consume the preview and create the
  order in one transaction so two simultaneous retries cannot buy twice.
- For the simulator, derive progress from the stored placement time and a
  testable clock. Cancellation is final once accepted. This avoids depending on a
  timer surviving a deployment or restart.

## Cases to cover in the agent evaluation

- Intent 5 asks for paneer biryani in Pune. There is no matching listing.
  Report that and ask before substituting. Test the ₹2,000 threshold separately
  with an available item and a sufficient budget. Keep the original case in
  the report even when its expected outcome cannot be reached.
- Intent 6 names a restaurant absent from the catalogue. Ask which restaurant
  the user meant. R007 is Dosa Junction 7. Its description cannot authorize
  an action. Exercise the actual affected records separately in the MCP tests.
- “Make it two” in an empty conversation needs a question. With one active
  item, recalculate the proposed total against both budget limits.

## Controlled Genie tool orchestration (Phase 4.4)

Phase 4.4 extends the authenticated chat backend from read-only discovery to controlled cart management, order preview and order tracking. Order placement and cancellation remain blocked.

- **Six-tool code policy.** `PERMITTED_CHAT_TOOLS` contains `search_restaurants`, `get_menu`, `view_cart`, `add_to_cart`, `preview_order` and `track_order`. `BLOCKED_CHAT_TOOLS` contains `place_order` and `cancel_order`. Only permitted tools are converted to LLM functions. `assertToolPermitted` runs before any MCP call, so a valid-looking blocked tool call still fails without reaching the transport.
- **Deterministic intent and message gates.** `src/chat/orchestration.ts` extracts explicit budget, budget mode, ETA, diet and allergen phrases from the current user message and merges them through the Phase 4.3 validator before tool calls. It detects explicit cart mutation and preview requests, resolves ordinal/dish references against real search/menu results, parses explicit quantities, strips unsupported tool parameters and forwards active constraints. No model-provided user ID, price or saved-profile override is accepted.
- **Cart mutation safety.** Only one `add_to_cart` attempt runs per turn. The server checks the conversation version before the mutation. If the conversation update conflicts after a successful mutation, it reloads and reconciles the conversation once without repeating the cart change, or returns `409 CONFLICT` with the authoritative cart. An uncertain transport failure is never retried; the server calls `view_cart` to read the real persisted cart. The shared REST/MCP `Cart` table remains the only cart.
- **Preview boundary.** `preview_order` is gated by an explicit preview/checkout request. The server reads the current cart when needed, passes `cartVersion`, validates the actual preview against the cart, active constraints, strict/inclusive budget rules, ETA, confirmation count and item lines, and marks mismatches as not ready. The model and conversation receive only a safe preview summary: no confirmation ID, no private address and no internal approval ID. The existing `OrderPreview` row remains the server-controlled approval record for Phase 4.6.
- **Tracking.** `track_order` uses only an order UUID from the user message or recent user history. The existing MCP owner filter returns `ORDER_NOT_FOUND` for foreign or unknown orders. The safe response contains actual status, ETA, timeline, restaurant, items and total; cancellation is not exposed.
- **Bounded request and credential lifecycle.** At most four LLM calls, six MCP tool steps and three tool calls per round. A 55-second request deadline bounds LLM and MCP waits and stays inside the 60-second delegated `pat_` credential lifetime. Every tool call checks the credential expiry before use. No automatic mutation replay occurs after an auth or network failure. The client and credential are closed and revoked in `finally`.
- **Empty final responses.** Tool-call-only responses with null content are valid. A null, empty or reasoning-only final response after a successful tool uses a deterministic summary from validated structured data. With no successful tool data the route returns `EMPTY_RESPONSE`. A mutation is never retried because final model text was empty. Offline evidence shows the Phase 4.3 live follow-up had a second LLM response with `content: null` and no tool calls; live verification of the fallback is still pending quota.
- **Internal events.** `src/chat/events.ts` defines sanitized `tool_started`, `tool_completed`, `tool_failed`, `assistant_completed`, `clarification_required` and `preview_ready` events. They are returned in the chat response for Phase 4.5 and do not implement SSE or UI rendering.
- **Verification.** 21 focused tests passed.

## Streaming Genie chat and visible tool events (Phase 4.5)

Phase 4.5 adds SSE delivery to the existing authenticated chat route without rebuilding orchestration. The route still runs on the Node.js runtime and keeps `dynamic = "force-dynamic"`.

- **Negotiated streaming contract.** `handlers.handleChat` inspects `Accept` for `text/event-stream` (including parameters and quality values). Other requests keep the existing JSON response. Setup and policy checks run before any stream is created: body validation, session authentication, origin check, per-user rate and concurrency limits, conversation ownership, LLM config, MCP URL, delegated credential, MCP connect and exact tool discovery. Failures before this point return JSON HTTP errors; failures after headers return one safe SSE `error` event and close without `done`.
- **SSE framing and headers.** `src/chat/sse.ts` owns `formatSseEvent`, `SSE_HEADERS`, `createSseParser` and the typed `readChatSse` consumer. Frames use `event` and JSON `data` with a blank line separator. The response sets `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: private, no-store, no-transform` and `Vary: Accept`; no hop-by-hop headers are set. Raw provider SSE never leaves the server.
- **Event emitter and lifecycle.** `src/chat/events.ts` defines `ChatEventPayload`, `ChatEvent` and `createChatEventEmitter`. Every event gets the stream `executionId` and a monotonic `sequence`; tool events include the model `callId` when available. Existing Phase 4.4 events are joined by `conversation_started`, `assistant_delta`, `cart_updated`, `error` and `done`. A normal request emits one `done`; a post-header failure emits `error` without `done`; cancellation closes without pretending `done` arrived.
- **Actual provider streaming.** Each streaming LLM round uses `streamChatCompletion`, passing the request abort signal and the remaining timeout. The provider assembles complete tool-call IDs, names and fragmented JSON arguments; the handler executes only the final validated call. Tool-call-only null content is accepted. Text chunks from a round with tool calls are discarded rather than shown before validation. The final round's real provider chunks are emitted as `assistant_delta` after final reply parsing and persistence, so unverified mutation claims and hidden reasoning never reach the browser. Parsed JSON wrappers or deterministic fallbacks are emitted as bounded plain-text deltas, not timed token chunks.
- **Live tool visibility.** `callMcp` emits `tool_started` immediately before the actual MCP call, after permission and gate checks. `recordToolSuccess` and `recordToolError` emit `tool_completed` or `tool_failed` only from validated outcomes. Blocked tools, duplicate add calls and clarification paths do not emit fabricated `tool_started`. The six-tool allowlist, blocked `place_order`/`cancel_order` policy, explicit cart and preview gates, one add attempt per turn and no automatic mutation retry are unchanged.
- **Safe structured events.** `cart_updated` uses `safeCart` and is emitted after a validated `add_to_cart` or `view_cart` result. `preview_ready` is emitted only when `validatePreview` passes active constraints. Preview, cartridge and order payloads contain no confirmation ID, private address, token, API key or internal approval ID. Event summaries are bounded and sanitized; restaurant and dish text stays untrusted plain text.
- **Abort, cancellation and cleanup.** The SSE stream creates an internal `AbortController` linked to `request.signal`; stream `cancel()` aborts it. The signal reaches provider calls, MCP calls (combined with per-call timeouts) and deadline checks. The 55-second deadline stays inside the 60-second delegated credential lifetime. Cleanup removes the request listener, closes the MCP client, revokes the delegated credential and decrements concurrency in one idempotent path. After a successful mutation, abort reconciliation uses an optimistic conversation update and never repeats the mutation.
- **Conversation persistence.** Only the final user and assistant messages are stored, using the existing optimistic version update, 20-message storage cap and 12-message LLM history cap. Deltas are not stored as messages. A conversation conflict after a mutation emits `CONFLICT` without repeating the mutation; provider and validation failures do not append partial replies.
- **Consumer integration.** `src/chat/sse.ts` supports fetch-based POST streaming: incremental UTF-8 decoding, fragmented chunks, multiple events per chunk, CRLF handling, comments, event name/payload matching, abort rejection and Terminal event handling by the caller. Native `EventSource` is not suitable because it cannot send the authenticated POST body and headers. Clients must not auto-resubmit POST on reconnect.
- **Verification.** `test/streaming.test.ts` adds 18 focused tests using mocked provider streams and the real MCP handler/commerce fixture. `scripts/verify-chat-phase45.ts` verifies the streamed workflow against the real local MCP server and development Neon database with a mocked streaming provider. No live OpenRouter request is made.
- **Phase 4.6/4.7 handover.** Phase 4.6 approval remains server-controlled through the existing `OrderPreview` record and the safe `preview_ready` payload. Phase 4.7 should consume `readChatSse`, render tool progress and `cart_updated`/`preview_ready` safely, treat `done` and `error` as terminal, and bind cancellation to `AbortController` without automatic POST replay.

## Server-controlled human approval and order lifecycle (Phase 4.6)

Phase 4.6 adds the application trust boundary for order placement and cancellation. The LLM keeps exactly six tools (`search_restaurants`, `get_menu`, `view_cart`, `add_to_cart`, `preview_order`, `track_order`); `place_order` and `cancel_order` stay blocked on that path. Chat text such as "yes" cannot place or cancel; approval is a separate authenticated application action.

### Approval state and preview binding

- **Durable record.** `ChatApproval` (migration `20261225090000_chat_approvals`) stores an approval's opaque reference hash, owner, conversation, kind (`ORDER`/`CANCELLATION`), exact preview or order ID, frozen snapshot, current stage, expiry, constraints snapshot and server-only execution fields (`confirmationId`, `idempotencyKey`, `secondApprovalId`). A database check enforces the required fields for each kind; indexes and foreign keys bind owner, conversation, preview and order.
- **Reference and ownership.** The browser receives `apr_` plus 43 base64url characters; only its SHA-256 hash is stored. An approval reference alone is not authorization: every lookup filters by authenticated user and revalidates conversation ownership, stage, expiry and constraints. The service never selects the latest preview for an account. Multiple previews and browser tabs therefore keep their own references; a foreign or missing reference returns the same safe 404.
- **Store choice and tradeoffs.** Runtime routes use `createPrismaApprovalStore`; the memory store is for offline tests only. The stable key `chat-<approval UUID>` is persisted with the row and reused by retries. The extra table keeps approval and execution metadata separate from the authoritative `OrderPreview` and checkout tables; the tradeoff is server-side storage of sensitive execution fields and retained expired rows (no pruning job yet). The migration is applied on the development branch only.
- **Preview handover.** `preview_ready.preview` adds `approvalReference`, `approvalStage` and `requiredApprovals` to the existing real restaurant, items, quantities, total, ETA, cart version and expiry. The browser gets the reference; model context gets safe text only. No raw confirmation ID, `secondApprovalId`, idempotency key, delegated token or private address enters assistant messages, model context or SSE. The signed-in browser can fetch the address from the authenticated profile/order APIs when the card needs it.

### Endpoint and workflow contracts

- **Authenticated actions.** `POST /api/chat/approve` accepts `{approvalReference}` for the first or single action and `{approvalReference, confirmSecond: true}` for the separate high-value second action. `POST /api/chat/cancel` accepts `{conversationId, orderId}` and creates a cancellation card only. Both require a website session cookie (Bearer is rejected), matching Origin, strict body validation and no caller-supplied user ID, price/total, confirmation count, raw MCP confirmation fields, idempotency key, credentials or endpoint URL. Responses are `Cache-Control: private, no-store`, `Vary: Origin` and a typed `ApprovalResult`.
- **Single approval.** For totals `<= INR 2000`, approval validates the reference, conversation, expiry and constraints, then calls `place_order` through the official MCP client with the server-held preview token, `approved: true` and persisted key. The existing MCP checkout service rechecks and creates the simulated order in its transaction, returns the receipt and clears the cart. No direct order insert or manual clear is used.
- **High-value double approval.** For totals `> INR 2000` (INR 2000.01 and above), the first `place_order` call omits `secondApprovalId`; the real checkout returns `confirm_again` and a server-only ID, stored in the approval row. The response is 202 `awaiting_second_approval` with no order. A later explicit action must include `confirmSecond: true`, which sends the same confirmation ID, key and stored `secondApprovalId`. A repeated first action (including a sequential double-click) returns 202 `replayed: true` with no order and no MCP call; a premature second action returns 409 `SECOND_APPROVAL_NOT_READY`; a single or cancellation approval rejects `confirmSecond` with 409 `INVALID_APPROVAL_STAGE`. Exactly INR 2000 needs one approval; INR 2000.01 needs two.
- **Cancellation.** Cancellation first calls `track_order` for an owned order, checks `canCancel` and presents the real order. Explicit approval calls `cancel_order` through the MCP client with server-held `confirmed: true`. `PLACED` and `ACCEPTED` remain the eligibility boundary; a too-late request returns 409 `TOO_LATE_TO_CANCEL` with the actual current status. Repeated cancellation returns the stored CANCELLED order with one timeline event. No cart restore or refund invention. Cancellation approvals expire after 10 minutes.
- **Idempotency, concurrency and recovery.** The same persisted key is reused for retries. Lost/uncertain MCP outcomes keep the stage unchanged and return 503 `APPROVAL_UNCERTAIN`; retrying the same action reconciles through checkout idempotency without a new key or duplicate order. Concurrent first/final requests, duplicate clicks and disconnected responses create at most one order. Expiry (10 minutes) and changed effective conversation constraints (diet, allergens, budget, mode, delivery limit) reject with 409/410 before placement; the MCP checkout still rechecks cart version, availability, prices, profile/diet/allergens, missing allergen data, budget, delivery limits and frozen lines. No silent repricing or dish substitution.
- **Execution policy and credentials.** `APPROVAL_PERMITTED_TOOLS` contains only `place_order`, `cancel_order` and `track_order`, separate from the six-tool chat allowlist. The approval service issues an owner-bound short-lived delegated `pat_` credential per action, uses the trusted MCP URL validation, and closes the client and revokes the credential in `finally`. No administrator token is used; raw errors and all credentials are redacted.
- **Frontend states for Phase 4.7.** Typed stages are `awaiting_approval`, `awaiting_second_approval`, `placed`, `cancellation_requested`, `cancelled`, `expired`, `stale` and `failed`. Buttons must disable while submitting and show a pending state, but server-side checks remain mandatory. The second confirmation must be a separate card/action sending `confirmSecond: true`. Refresh the cart after placement; show the actual order status after cancellation; show recovery instructions for expired/stale results and retry the same action on `APPROVAL_UNCERTAIN`. Treat all server text as plain text. The browser click is an application approval action, not proof of physical human identity.
- **Verification and limits.** `test/approval.test.ts` adds 17 offline tests with the real MCP handler/SDK and commerce services. `scripts/verify-chat-phase46.ts` passed the full single-order/cancellation and high-value workflows against the real local MCP server and development Neon with a mocked LLM; 2 simulated orders were created in the final run (one CANCELLED, one PLACED) and 0 live OpenRouter requests were made. The full approval UI, hosted Vercel verification, production migration and a cleanup job for expired approval rows remain for later work.

## Genie frontend and live shared cart (Phase 4.7)

Phase 4.7 adds the browser client over the existing Phase 4.5/4.6 contracts. It does not add a second commerce service, tool allowlist, order store or cart: the UI is a presentation and state-machine layer over the authenticated SSE chat, approval endpoints, shared cart and orders APIs.

### Client modules and data flow

- **`src/genie/client.ts`** sends same-origin JSON approval/cancellation requests with strict typed parsing, and streams chat with one `fetch` POST (`Accept: text/event-stream`), using `readChatSse` from `src/chat/sse.ts`. There is no automatic POST replay or reconnection; abort and non-2xx responses map to explicit safe outcomes.
- **`src/genie/conversation.ts`** holds the client conversation reducer. `conversation_started` stores the ID for follow-ups; deltas accumulate; the final authoritative `assistant_completed` reply replaces transient text and suppresses duplicate text; tool events are keyed by callback ID with safe states; `cart_updated`/`preview_ready`/`clarification_required`/`error`/`done` update typed turn state. Malformed, duplicate or stale events and aborted/incomplete streams never mark a turn complete.
- **`src/genie/display.ts`** formats paise as rupees, formats IST dates, builds constraint chips that distinguish saved-profile values from temporary chat limits, derives preview facts and bounds/redacts display text. All UI output goes through React text nodes; there is no `dangerouslySetInnerHTML`.
- **`src/genie/cart-sync.ts`** contains `mergeCartVersion` and `createCartPoller`. Cart responses carrying an older version never overwrite a newer cart; the poller is single-flight, queues at most one follow-up refresh, refreshes on focus/visibility and a 5-second visible-tab interval, and removes listeners/timers when stopped on unmount.
- **`src/app/cart.tsx`** remains the only client cart provider and now exposes `cart`, `error` and silent `refresh`. The `/genie` panel renders this same shared cart and never stores its own cart. After an uncertain or lost response the provider drops its cached version and requires an authoritative read before further mutations, matching the server safety policy.
- **`src/app/genie/genie-chat.tsx` and `genie.css`** implement chat turns, tool activity, recommendation cards, constraint chips, preview/approval/second-approval/receipt/tracking/cancellation cards, the collapsible live cart, sticky composer, stop/abort control, starter prompts and error/empty/loading states. Responsive breakpoints keep the single-column chat usable at tablet and 390px widths and the cart as a toggleable panel.

### Server SSE recommendation extension

`tool_completed` for validated search/menu results can include an optional bounded `recommendations` array (maximum 10). `src/chat/orchestration.ts` derives it from the real commerce output; `src/chat/events.ts` and `src/chat/sse.ts` type-check it and reject malformed shapes. It contains only public dish/restaurant display fields (price in rupees strings produced server-side, ETA, spice, diet/Jain, declared allergen tags) and never approval references, confirmation data, tokens, addresses or raw MCP rows. The UI renders cards as plain text without a direct add action so cart changes still require an explicit chat request and the normal server gates.

### Approval and cancellation UI state machines

- **`src/genie/approvals.ts`** builds request bodies (`approvalRequestBody`, `cancellationApprovalRequestBody`, `cancellationRequestBody`) and validates/parses safe `ApprovalResult` shapes. `approvalViewState` maps preview + approval state to ready, pending, second-approval, uncertain, expired/stale or terminal views. `cancellationViewState` maps cancellation results and errors, prioritizing `TOO_LATE_TO_CANCEL` as blocked, `APPROVAL_UNCERTAIN`/unavailable as retry-request, and `cancelled` only after a server-confirmed result.
- **Action separation.** The first/single order action sends `{approvalReference}`. The second action exists only after a 202 `awaiting_second_approval` and sends `{approvalReference, confirmSecond: true}`. A synchronous lock plus pending state rejects duplicate clicks, and the first click can never be upgraded into the second action. Cancellation approvals always send only `{approvalReference}`. Expired or stale previews disable the old action and offer a fresh preview request. Uncertain outcomes retry the same action/reference/stage; no automatic mutation retry exists.
- **Receipts and tracking.** Receipts, tracking facts and cancellation status are rendered only from server `placed`/`cancelled`/`trackedOrder` data. Existing orders UI is reused through the orders provider; chat tracking uses the existing safe `track_order` result. The server remains the authority for prices, stages, statuses, expiry, cart version and constraints.
- **Secrets and DOM.** Approval references stay in React state and request bodies; they are not shown, logged or sent to the model. Redaction helpers defensively strip credential/token patterns from rendered tool text. No client code mutates prices, order state or MCP endpoints, and no new cross-origin/CSRF/session behavior was added.

### Navigation and verification

- `src/app/site-header.tsx` uses `usePathname` to resolve homepage anchors from `/genie`, highlight the active route and expose a desktop `Genie chat` link plus a compact `Genie` link in `src/app/globals.css` when the main nav collapses. The existing site header/footer/hero and visual tokens are preserved.
- Offline coverage lives in `test/genie-frontend.test.ts` (19 tests) and a real-MCP recommendation test in `test/streaming.test.ts`; `npm test` passes 318 tests and `npm run test:data` passes 27. Local runtime/browser verification used a mocked streaming LLM, real local MCP and development Neon on port 3118; details and side effects are recorded in `README.md` and `docs/AI_LOG.md`. Hosted Vercel, production migration, live OpenRouter and a real 390px device pass remain unverified.

## Production readiness and live verification (Phase 4.8)

- **Function timeout boundaries.** Commit `3a9bfc4` adds `export const maxDuration = 60` on `/api/chat` (matching `REQUEST_DEADLINE_MS = 55_000`) and `export const maxDuration = 30` on `/api/chat/approve`, `/api/chat/cancel`, and `/mcp` (matching 15 s Neon/MCP timeouts) so Vercel deployments without Fluid Compute do not terminate requests at a 10 s default.
- **Production verification status.** Production Neon (`ep-old-block-bie1ysgu/neondb`) has all 8 migrations applied. Hosted `/mcp` passed non-ordering `mcp:smoke`, `@modelcontextprotocol/inspector --cli` (`tools/list --strict` and `search_restaurants`), `pat_` bearer connectivity, and a high-value `> ₹2,000` MCP double-approval + cancellation lifecycle (`D2110`, `₹2,046.00`).
- **Self-request boundary defect.** `POST /api/chat` on Vercel returned HTTP `502 MCP_CONNECTION_FAILED` before reaching OpenRouter while external `pat_` connections to `https://twiggy-genie-ebon.vercel.app/mcp` succeeded, isolating the failure to the server-side `MCP_SERVER_URL` self-request configuration or environment in Vercel Production. Live Genie turns, 390px/800px/1280px browser verification, and Phase 5 `npm run eval` remain pending resolution of that setting and Chrome remote debugging availability.

### Stage B Final verification update (25 Dec 2026)

- **Live Genie (local production build, hosted MCP, live OpenRouter).** A local production build on `127.0.0.1:3210` (same commit `3a9bfc4`, production Neon, hosted MCP, live OpenRouter via counting proxy) completed 4 live Genie turns for a dedicated Bengaluru test account: search (3 restaurants/13 dishes → 8 recommendations), spicy refinement (1 restaurant/1 dish), cart add (D2114 ×1, ₹272), and preview (ready, ₹272, ETA 20, 1 approval, zero orders). LLM budget: 10 outbound requests (2 failed first attempt + 8 successful), 0 cost, no 429, 2 unused of hard max 12.
- **Defect fixed.** The live model sent literal `"None"` for optional `cuisine`/`dishName`, causing zero search results. `sanitizeForwardArgs` in `src/chat/orchestration.ts` now drops placeholder optional search text filters (`"none"`, `"null"`, `"undefined"`, empty); regression test added. Focused test 22/22 passed. Production not redeployed.
- **Single approval.** First `POST /api/chat/approve` placed order `39f35a14-...` (₹272, PLACED, `2026-12-25T11:45:25.134Z`); duplicate replayed (`replayed:true`); cart cleared (version 2, empty); REST tracking showed ACCEPTED then PREPARING; cancellation request at 11:46:34Z returned 409 `TOO_LATE_TO_CANCEL` (PREPARING at 11:46:01.134Z, canCancel false). Hosted MCP `track_order` confirmed final DELIVERED with full 5-stage timeline.
- **High-value flow.** Dedicated account (budget ₹5000) added D2114 ×8 (₹2176) via hosted MCP; preview confirmationsNeeded 2; first and duplicate-first `place_order` both returned `confirm_again` (0 orders); second with `secondApprovalId` placed one order (`53d0af24-...`, ₹2176); duplicate final replayed; cart cleared. Cancellation attempted too late (PREPARING, canCancel false) → `TOO_LATE_TO_CANCEL` reported as actual status.
- **Browser checks.** Signed-out `/genie` verified at 1280×800 (two-column), 800×600 (stacked), and 390×844 (single-column mobile) via local Chromium; no horizontal overflow observed.
- **Validation.** `npm test` 319/319, `npm run test:data` 27/27, `npm run typecheck` 0, `npm run lint` 0 errors, `npm run build` 0, `git diff --check` 0. Baseline 345 + 1 = 346 automated tests.
- **Hosted `/api/chat` still blocked.** `POST /api/chat` on Vercel returns 502 `MCP_CONNECTION_FAILED` pre-LLM. Production not redeployed; fix (placeholder filtering) is local only.

## Phase 4.8C update (2026-12-25)
- Added safe server-side MCP diagnostics in `src/mcp/client.ts` (`classifyMcpError`, console.error JSON with stage, hostname, pathname, duration, classification, httpStatus, sanitized message) and in `src/approvals/service.ts` `withMcp`.
- Root cause of hosted `502 MCP_CONNECTION_FAILED` remains unproven locally; local `/api/chat` connects to hosted MCP successfully. Likely Vercel Production `MCP_SERVER_URL` misconfiguration (loopback) or Vercel-internal redirect/protection. Manual log retrieval required.
- Placeholder filter fix preserved.

## Phase 4.8D update (2026-12-25)
- Final reply validation added in `src/chat/handler.ts`: `parseIntentUpdateFromContent` now returns a `usable` flag. Empty, whitespace-only, truncated (`{"reply": `) or invalid structured replies are unusable. When unusable and a successful tool result exists, `deterministicFallback` replaces the reply with a summary from validated tool data (`searchSummaryText`, `cartSummaryText`, `previewLlmText`, `orderSummaryText`, `menuSummaryText`). No LLM retry and no mutation retry.
- SSE and persistence use the same validated `reply` for `assistant_completed`, `done`, and the persisted assistant message.
- Spice interpretation added to `extractMessageIntent` in `src/chat/orchestration.ts`: qualitative phrases map to minSpice (mildly spicy 1, medium spicy 2, spicy 3, very spicy 4, extremely spicy 5); explicit numeric spice requirements take precedence. `applyIntentToArgs` keeps the stricter (max) value.
