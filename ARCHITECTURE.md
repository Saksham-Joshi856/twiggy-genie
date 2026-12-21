# How a cart becomes an order

## Current code

`foodConflict` checks one dish. `quoteCart` checks every line in a proposed
cart and computes the price and ETA. Both functions take plain values so that
tests can cover them without a database or language model. Neither writes data.

## Planned request flow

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

## Decisions to verify against the official data

- Internally, use integer paise. Convert rupees at the API boundary. “Under
  ₹300” means at most 29,999 paise. The lower of the profile and request caps
  wins. A larger order requires an explicit budget change first.
- Model parallel preparation at one restaurant and travel at 20 km/h. ETA is
  the slowest preparation time plus travel rounded up to a whole minute.
  Distance is supplied to the current rule. Coordinate lookup is still pending.
- Require a vegetarian tag and an explicit Jain flag for Jain orders. Egg
  orders require an egg-compatible diet. Check declared allergens separately.
  The small alias list is provisional. The importer must verify the dataset's
  vocabulary and distinguish missing information from an empty list.
- A successful quote only reports the number of approvals needed. The next
  stage must issue a short-lived preview ID bound to the authenticated user
  and cart. A cart edit invalidates the preview. For totals above ₹2,000,
  require a separate second approval. Consume the preview and create the
  order in one transaction so two simultaneous retries cannot buy twice.
- For the simulator, derive progress from the stored placement time and a
  testable clock. Cancellation overrides progress. This avoids depending on a
  timer surviving a deployment or restart.
