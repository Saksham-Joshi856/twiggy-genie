# How a cart becomes an order

## Implemented in Phase 1A

The current application stops at catalogue search. It uses one Next.js App
Router project in the existing repository.

```text
GET / → src/app/page.tsx → DishSearch → POST /api/search
                                         ↓
                                    loadCatalogue
                                         ↓
                                     findDishes → quoteCart → foodConflict
                                         ↓
                                  JSON results → DishCards
```

- The layout and page are Server Components. The page renders the header
  and a Client Component for the form, request state and result sorting.
  The browser loads the initial demo through the same endpoint as later searches.
- The Node.js route handler accepts only supported fields and fixes the demo
  location to Bengaluru (12.9716, 77.5946). Request prices, raw restaurant
  records and alternate coordinates are rejected. The handler converts the
  rupee digits to integer paise. The entered budget acts as the temporary
  profile cap. Strict `under` reduces the request cap by one paisa. There is
  no authenticated or saved profile yet.
- The handler loads the v1 JSON files on demand, caches a validated catalogue
  per server process and retries after a failed load. It adds the structured
  food kind to each search result. Only selected fields reach the browser.
  Missing data produces a recoverable 503. The static page build needs no
  catalogue. A future database implementation can replace this loading step.
- Strict TypeScript uses bundler resolution and permits explicit `.ts`
  imports for Node's existing test runner. `next typegen` generates a fresh
  set of route declarations for `tsc`. The duplicate development copy is
  excluded to avoid declaring the same global layout types twice.

## Current code

`foodConflict` checks one dish. `quoteCart` checks every line in a proposed
cart and computes the price and ETA. Both functions take plain values so that
tests can cover them without a database or language model. Neither writes data.

`loadCatalogue` reads the two v1 JSON files into maps keyed by official ID.
Dishes can share names at the same restaurant. For example, R001 has two
Rava Upma listings, D0003 at ₹343 and D0004 at ₹286. IDs keep them distinct.
The loader selects structured restaurant fields and drops descriptions.

`findDishes` filters local open restaurants, computes the great-circle distance
once per restaurant, and calls `quoteCart` on each candidate. This keeps search
and checkout estimates consistent. The current snapshot uses `is_open` for
availability and preserves the supplied hours. Query filters are explicit.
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
database. Only IDs and requested quantities come from clients. Restaurant prose
does not belong in a policy decision or an instruction to the agent.

## Planned data model

| Records | Purpose |
| --- | --- |
| Users, profiles, access tokens | Identity, address, city, diet, allergens and default budget. A token resolves to exactly one user. |
| Restaurants, dishes | Location, hours, ratings and structured menu attributes from the supplied data. |
| Carts, cart items | One user's draft with a version that changes on every edit. |
| Previews | User, cart version, quoted total, destination, expiry, approval stage and consumption time. |
| Orders, order items | Snapshot of purchased items and prices, user, placement time and cancellation status. |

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
