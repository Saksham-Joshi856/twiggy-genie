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
A read reports that problem without silently removing items. Future preview
and placement must recheck eligibility even when the version still matches.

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

## Planned request flow after Phase 1A

```mermaid
flowchart TD
    UI["Genie chat and cart"] --> Agent["Server-side agent"]
    Agent --> MCP["Streamable HTTP /mcp"]
    Client["External MCP client"] --> MCP
    MCP --> Commerce["Commerce service"]
    API["Commerce HTTP API"] --> Commerce
    Commerce --> Rules["Food and cart rules"]
    Commerce --> DB[("Postgres")]
```

Use one Node app for the three components. The agent calls the same remote tools
as an external client. Commerce loads prices, food tags and ownership from the
database. Clients supply dish IDs, quantities and optional request limits. Restaurant prose
does not belong in a policy decision or an instruction to the agent.

## Database design prepared in Phase 1B.2

The [Prisma schema](prisma/schema.prisma) and [initial migration](prisma/migrations/20261221124032_init_commerce/migration.sql)
are deployed on development Neon as of Phase 1B.3. Checkout remains a future service responsibility. Search reads the two catalogue tables.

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
| OrderPreview | UUID `id` | Unique confirmation token hash, user, cart, version, price, destination, approval counts, creation, expiry and consumption times. |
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
at placement. Later menu edits cannot change those stored values. A future
service must treat the snapshots as immutable. Restrictive foreign keys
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

### Database checks and future checkout transaction

The SQL migration adds checks that Prisma cannot declare in the schema.
Preserve them when reviewing future migrations. They cover positive prices,
totals and quantities, nonnegative budgets, versions and times, valid coordinates,
ratings and spice levels from 0 to 5, price bands 1 to 4, Jain eligibility,
allergen entries, token dates, approval counts and terminal order timestamps.
The profile accepts two missing coordinates together. A preview requires a
complete destination. City-only evaluation accounts need a resolved destination
before checkout.

The future service must perform these steps.

1. Lock the user's cart or conditionally update its expected version. Save
   the line changes and increment the version in one transaction. Enforce
   one restaurant across all lines. Clearing the cart also increments its
   version and clears its restaurant. Never reset the version after checkout.
2. Quote trusted records with `quoteCart`. Store the result, current cart
   version, destination, expiry and the hash of a fresh confirmation token.
   The version is a snapshot. A foreign key to the live version would
   prevent the next cart edit.
3. For each explicit approval, check the authenticated owner, expected
   approval stage, current cart version, live expiry and unused state.
   Increment once per distinct action. A retry of stage one must never
   count as stage two. The SQL check requires one approval at 200,000 paise
   and two above it. Completed approvals cannot exceed the required count.
4. For final approval, lock the draft and preview in a consistent order.
   Recheck the owner, version, address, restrictions, budget, restaurant
   availability and quote. Require a fresh preview if the terms changed.
   Use the database clock to conditionally consume the unused, unexpired
   preview. Require exactly one changed row. Insert one order and its
   nonempty snapshot lines, verify their sum, and clear and advance the cart
   in the same transaction. Roll back every change on failure.

A check constraint can compare stored timestamps and counts. It cannot
observe the passage of time, verify a human action, or sum other rows.
The future service also owns status transitions from `PLACED` through
`ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY` and `DELIVERED`, plus the
`CANCELLED` path. Write the matching terminal timestamp with its status.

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
- A successful quote only reports the number of approvals needed. The next
  stage must issue a short-lived preview ID bound to the authenticated user
  and cart. A cart edit invalidates the preview. For totals above ₹2,000,
  require a separate second approval. Consume the preview and create the
  order in one transaction so two simultaneous retries cannot buy twice.
- For the simulator, derive progress from the stored placement time and a
  testable clock. Cancellation overrides progress. This avoids depending on a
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
