# Twiggy Genie architecture

Twiggy Genie combines a Next.js food commerce application, an authenticated remote MCP server, and a Genie chat interface. The LLM interprets requests and proposes tool calls. Server code validates identity, constraints, prices, previews, and approval state. Prisma persists carts, orders, conversations, and approvals in Neon PostgreSQL. All orders and delivery progress are simulated.

This document describes the local implementation at `main` baseline `f60d6463a3a688829a49cae987ca9fd44a7a8ffa` plus the uncommitted FINAL-2 quantity-clarification guard and regression tests. The [challenge brief](docs/BRIEF.md) defines requirements; the [README](README.md) covers setup and the product demo. A local Git HEAD or working tree is not proof of the revision running on Vercel.

## System and trust boundaries

~~~mermaid
flowchart LR
    U["User"] --> B["Browser: Genie, cart, orders"]
    B --> R["Next.js API routes"]
    B --> H["Preview and explicit approval action"]
    H --> A["Separate approval API"]
    X["External MCP client"] -->|personal or evaluation bearer token| M["Authenticated remote MCP server /mcp"]
    R --> I["Authentication and identity"]
    R --> C["Chat orchestration"]
    R --> S["Shared commerce services"]
    A --> I
    A --> P["Approval service"]
    C -->|bounded prompt and tool schemas| L["OpenRouter LLM: probabilistic reasoning"]
    L -->|native tool-call proposal or reply| C
    C -->|six permitted tools| MC["Remote MCP client"]
    P -->|place, cancel, track after approval| MC
    MC -->|short-lived owner-bound bearer token| M
    M -->|eight typed tools| S
    C --> D["Prisma ORM"]
    I --> D
    P --> D
    S --> D
    D --> N["Neon PostgreSQL: persistent state"]
~~~

The LLM does not hold a database credential and cannot invoke `place_order` or `cancel_order` through the general chat loop. A browser approval action passes through the separate approval API before the server calls those MCP tools. An external MCP client authenticates independently with its user's bearer token and is responsible for obtaining real human consent before it supplies the tool approval flags. Those flags are required by the server but cannot prove a physical person clicked in an external client.

### Component responsibilities

| Component | Responsibility | Source |
| --- | --- | --- |
| Presentation | Search, Genie chat, visible tool activity, approval cards, shared cart, order status | [Genie page](src/app/genie/genie-chat.tsx), [cart UI](src/app/cart.tsx), [client state](src/genie/conversation.ts) |
| Authentication | Password verification, web sessions, personal/evaluation tokens, identity lookup, origin checks, delegated MCP credentials | [Handlers](src/auth/handlers.ts), [credentials](src/auth/credentials.ts), [delegation](src/auth/delegation.ts), [database store](src/lib/accounts.ts) |
| Conversation management | Owner-scoped constraints, recent search context, messages, optimistic version updates | [Conversation rules](src/chat/conversations.ts), [Prisma store](src/chat/prisma-conversations.ts) |
| LLM adapter | Validate server-only OpenRouter settings; issue native-tool and streamed completion requests; map provider failures | [Configuration](src/llm/config.ts), [provider](src/llm/provider.ts) |
| Chat orchestration | Reconcile saved and temporary limits, permit six tools, bound calls, validate tool results and final text, emit SSE | [Handler](src/chat/handler.ts), [orchestration](src/chat/orchestration.ts), [events](src/chat/events.ts) |
| MCP transport | Authenticate remote requests, create a request-scoped SDK server, validate tool schemas, delegate to commerce | [Handler](src/mcp/handler.ts), [auth](src/mcp/auth.ts), [server](src/mcp/server.ts), [tools](src/mcp/tools.ts), [client](src/mcp/client.ts) |
| Commerce | Search, food conflicts, quotes, cart planning, checkout rechecks, order progression | [Search](src/commerce/restaurants.ts), [food rules](src/commerce/food.ts), [quote](src/commerce/quote.ts), [cart](src/commerce/cart.ts), [checkout](src/commerce/checkout.ts), [orders](src/commerce/orders.ts) |
| Approval | Persist preview-bound approval stages; validate browser consent; call placement or cancellation with server-held values | [Handler](src/approvals/handler.ts), [service](src/approvals/service.ts), [Prisma store](src/approvals/prisma-store.ts) |
| Persistence | Prisma transactions, database-backed auth, catalogue, carts, previews, orders, conversations, approvals | [Schema](prisma/schema.prisma), [cart adapter](src/lib/cart.ts), [checkout adapter](src/lib/checkout.ts), [tracking adapter](src/lib/orders.ts) |
| Evaluation | Load 40 official intents, create fresh evaluator identities, collect chat/tool/order evidence, validate, checkpoint, report | [Runner](src/evaluation/runner.ts), [validators](src/evaluation/validators.ts), [metrics](src/evaluation/metrics.ts), [report](src/evaluation/report.ts) |

## Remote MCP architecture

The `/mcp` route uses the official TypeScript MCP SDK's Streamable HTTP transport in stateless JSON-response mode. Each POST gets a new server and transport; both close after the response. The route has no process-wide MCP session map. Authenticated GET and other unsupported methods return 405. Requests with a browser `Origin` must match the public origin; clients without that header are allowed. The transport caps request bodies at **64 KiB** and tool input at **100 elements**. Responses are private and uncached. [Transport implementation](src/mcp/handler.ts).

Every MCP request needs `Authorization: Bearer` with a valid `pat_` personal token or `eval_` evaluation token. Missing, expired, revoked, malformed, or browser-session credentials fail with HTTP 401 and a Bearer challenge. The token resolves to a database user and profile; tools never accept a caller-selected user ID. Account holders can mint/revoke 30-day personal tokens. `POST /api/eval/token` creates a fresh user and one-hour token for each valid profile. Genie's chat and approval services mint owner-bound, roughly one-minute delegated personal tokens and revoke them after use; expiry remains a backstop if cleanup fails. [MCP auth](src/mcp/auth.ts) · [token issuer](src/auth/credentials.ts) · [delegation](src/auth/delegation.ts).

| Tool | Kind | Service boundary |
| --- | --- | --- |
| `search_restaurants` | Read | Filter restaurants and dishes with saved and requested limits. |
| `get_menu` | Read | Return an eligible, paginated menu for a restaurant. |
| `add_to_cart` | Write | Quote the proposed whole cart, then persist an eligible add. |
| `view_cart` | Read | Return the authenticated user's current cart and limits. |
| `preview_order` | Write preview | Recheck the cart and create a short-lived, frozen preview. No order. |
| `place_order` | Write order | Require valid preview confirmation, explicit `approved: true`, stable idempotency key, and a second approval ID when needed. |
| `track_order` | Read with possible status advance | Resolve an owned order and persist due simulated milestones. |
| `cancel_order` | Write status | Require owned order and `confirmed: true`; reject cancellation after preparation starts. |

The [tool definitions](src/mcp/tools.ts) use strict Zod input schemas and validated structured success outputs. Failures set MCP `isError` and include a bounded `Error [CODE]` text message; REST and approval routes return their own coded errors. The general Genie loop exposes only six tools to the model. The separate approval service permits `place_order`, `cancel_order`, and `track_order`. External clients with remote Streamable HTTP and custom bearer-header support can connect to the same endpoint. OAuth is not implemented. An SDK smoke test and MCP Inspector CLI exercised the hosted endpoint; no specific third-party AI assistant connection is claimed.

## Workflow sequences

### A. Food discovery

~~~mermaid
sequenceDiagram
    actor User
    participant UI as Genie browser
    participant Chat as Authenticated chat API
    participant LLM as OpenRouter LLM
    participant MCP as MCP client and server
    participant Commerce as Search and quote services
    participant DB as Neon via Prisma
    User->>UI: Ask for food with constraints
    UI->>Chat: POST /api/chat with session
    Chat->>DB: Load verified profile and conversation
    Chat->>LLM: Prompt plus permitted native tool schemas
    LLM-->>Chat: Propose search_restaurants
    Chat->>MCP: Validate arguments, call with delegated token
    MCP->>Commerce: Search with saved and request limits
    Commerce->>DB: Read current restaurant and dish rows
    DB-->>Commerce: Structured catalogue records
    Commerce-->>Chat: Eligible results through MCP
    Chat->>LLM: Validated tool result
    LLM-->>Chat: Candidate final reply
    Chat-->>UI: Validated reply and SSE tool events
~~~

Search uses current catalogue rows. `foodConflict` and `quoteCart` apply dietary, declared allergen, money, and delivery rules in deterministic code. ETA combines the slowest preparation time with distance-based travel. The model can suggest a search but cannot broaden the saved profile.

### B. Cart mutation and frontend synchronization

~~~mermaid
sequenceDiagram
    actor User
    participant UI as Genie browser
    participant Chat as Chat orchestration
    participant MCP as add_to_cart
    participant Cart as Cart service
    participant DB as Neon via Prisma
    User->>UI: Explicitly ask to add a dish
    UI->>Chat: Message and conversation ID
    Chat->>Chat: Merge saved and temporary constraints
    Chat->>MCP: Validated add_to_cart arguments
    MCP->>Cart: Owner-bound add request
    Cart->>DB: Lock profile, read cart and current dish
    Cart->>Cart: Quote complete proposed cart
    Cart->>DB: Save item, limits and incremented version
    DB-->>Cart: Committed cart version
    Cart-->>MCP: Authoritative cart
    MCP-->>Chat: Cart result and tool activity
    Chat-->>UI: Cart update and /api/cart refresh
    UI->>UI: Merge by version, poll and refresh on focus
~~~

Cart writers lock the owner's profile row, check an expected version when supplied, and leave the saved cart unchanged on a rejected proposal. The frontend uses a single-flight, version-guarded poller; it also refreshes after mutations, focus, and visibility changes. [Cart adapters](src/lib/cart.ts) · [cart synchronization](src/genie/cart-sync.ts).

### C. Single-approval checkout

~~~mermaid
sequenceDiagram
    actor User
    participant UI as Genie browser
    participant Chat as Chat API
    participant MCP as MCP server
    participant Approval as Approval API and service
    participant DB as Neon via Prisma
    User->>UI: Request order preview
    UI->>Chat: Preview request
    Chat->>MCP: preview_order after current cart read
    MCP->>DB: Recheck cart and store OrderPreview
    Chat->>DB: Store ChatApproval with hashed reference
    Chat-->>UI: Safe preview and approval reference
    Note over UI,Approval: No order exists before a separate user action
    User->>UI: Review and click Approve
    UI->>Approval: POST /api/chat/approve with reference
    Approval->>Approval: Verify web session, Origin, owner, expiry and constraints
    Approval->>MCP: place_order with server-held confirmation and stable key
    MCP->>DB: Transaction rechecks cart and profile, consumes preview, creates order, clears cart
    MCP-->>Approval: Placed receipt
    Approval-->>UI: Receipt; refresh cart
~~~

The preview has a 10-minute lifetime. The raw confirmation ID, idempotency key, and delegated bearer credential stay on the server. Checkout rechecks the current cart, saved profile, restaurant, items, prices, limits, and address; a stale or expired preview needs a fresh review. A retry uses the same key and returns the existing order rather than creating another. [Checkout transaction](src/lib/checkout.ts) · [approval service](src/approvals/service.ts).

### D. High-value checkout: strictly above Rs. 2,000

~~~mermaid
sequenceDiagram
    actor User
    participant UI as Genie approval cards
    participant Approval as Approval API
    participant MCP as place_order
    participant DB as Neon via Prisma
    Note over UI,DB: Preview total exceeds 200000 paise
    User->>UI: First explicit approval
    UI->>Approval: Approve reference without confirmSecond
    Approval->>MCP: place_order with stored confirmation and key
    MCP->>DB: Persist first approval stage
    MCP-->>Approval: confirm_again and secondApprovalId
    Approval->>DB: Store awaiting_second_approval and secondApprovalId
    Approval-->>UI: Show separate second-approval card; no order
    User->>UI: Second explicit approval
    UI->>Approval: Same reference with confirmSecond true
    Approval->>MCP: place_order with stored secondApprovalId and same key
    MCP->>DB: Recheck and create exactly one simulated order
    Approval-->>UI: Receipt
~~~

Exactly Rs. 2,000 requires one approval; Rs. 2,000.01 requires two. A duplicate first click stays at the first stage and does not substitute for the second action. The second approval ID never goes to the browser or LLM. [Approval state tests](test/approval.test.ts) · [checkout tests](test/checkout.test.ts).

### E. Tracking and cancellation

~~~mermaid
sequenceDiagram
    actor User
    participant UI as Genie or Orders UI
    participant Approval as Cancellation and approval APIs
    participant MCP as track_order and cancel_order
    participant DB as Neon via Prisma
    User->>UI: Ask to cancel a specific order
    UI->>Approval: POST /api/chat/cancel with conversation and order IDs
    Approval->>MCP: track_order for verified owner
    MCP->>DB: Lock order and advance due simulated status
    MCP-->>Approval: Current status and canCancel
    Approval-->>UI: Cancellation approval card if eligible
    User->>UI: Explicitly approve cancellation
    UI->>Approval: POST /api/chat/approve with reference
    Approval->>MCP: cancel_order with confirmed true
    MCP->>DB: Lock order, read DB clock, recheck cutoff, persist CANCELLED timestamp
    MCP-->>Approval: Actual status or TOO_LATE_TO_CANCEL
    Approval-->>UI: Updated order status
~~~

The simulator computes `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` from elapsed time and the order's stored speed. It writes milestone timestamps on reads. Cancellation is permitted only while the current status is `PLACED` or `ACCEPTED`; the second check after the lock closes a race with preparation. There is no separate event table. [Tracking implementation](src/lib/orders.ts) · [status rules](src/commerce/orders.ts).

### F. Evaluation execution

~~~mermaid
sequenceDiagram
    participant Dataset as Official intents.json
    participant Runner as Evaluation runner
    participant Auth as /api/eval/token
    participant Chat as Hosted /api/chat
    participant Checks as Validators
    participant Files as Checkpoint and reports
    Dataset->>Runner: Validate and select intent IDs
    loop Each attempted intent
        Runner->>Auth: Create fresh evaluation identity from profile
        Auth-->>Runner: Owner-bound bearer token
        Runner->>Chat: Send intent with bearer token
        Chat-->>Runner: SSE events, tool evidence and final result
        Runner->>Checks: Compare evidence with expected behavior
        Checks-->>Runner: Pass, fail or blocked
        Runner->>Files: Write redacted per-case checkpoint
    end
    Runner->>Files: Write manifest, results, summary and report
~~~

The runner also checks order count through the authenticated orders API where relevant. It records failures separately from blocked infrastructure cases, does not count missing evidence as a pass, and records usage only when the provider reports it. The checkpoint tracks selection, dataset hash, model/deployment fields when available, and case results; a stored commit field is not independent verification of Vercel's deployed revision. [Evaluation runner](src/evaluation/runner.ts) · [report](docs/EVALUATION.md).

## Database design

The [Prisma schema](prisma/schema.prisma) has **13 models** across eight additive [migrations](prisma/migrations/). This ER diagram shows declared Prisma relations. `ChatApproval.orderId` is a scalar reference used by the service, not a declared Prisma relation to `Order`.

~~~mermaid
erDiagram
    User ||--o| Profile : has
    User ||--o{ AccessToken : owns
    User ||--o| Cart : owns
    User ||--o{ OrderPreview : requests
    User ||--o{ Order : places
    User ||--o{ Conversation : starts
    User ||--o{ ChatApproval : owns
    Restaurant ||--o{ Dish : offers
    Restaurant |o--o{ Cart : selected_by
    Restaurant ||--o{ Order : fulfills
    Dish ||--o{ CartItem : selected_as
    Dish ||--o{ OrderItem : recorded_as
    Cart ||--o{ CartItem : contains
    Cart ||--o{ OrderPreview : previewed_as
    OrderPreview ||--o| Order : becomes
    OrderPreview |o--o{ ChatApproval : approved_by
    Order ||--o{ OrderItem : snapshots
    Conversation ||--o{ ConversationMessage : stores
    Conversation ||--o{ ChatApproval : links
~~~

| Model | Stored role and key fields |
| --- | --- |
| `User`, `Profile`, `AccessToken` | Owner; saved city, address, diet, allergens, budget in paise, optional delivery limit; hashed web/evaluation/personal credentials with expiry and revocation. |
| `Restaurant`, `Dish` | Official catalogue IDs, city/location/open status, cuisine/rating, dish classification, declared allergen tags, price in paise and preparation minutes. |
| `Cart`, `CartItem` | One cart per user, optional restaurant, version, persistent tighter limits; line quantities keyed by cart and dish. |
| `OrderPreview` | Owner and cart version, frozen snapshot, total, address, confirmation-token hash, 10-minute expiry, approval count/stage, consumption and idempotency hash. |
| `Order`, `OrderItem` | Owner, unique preview, frozen restaurant/amount/address/ETA, simulation speed, current status and milestone timestamps; item name, quantity and unit-price snapshots. |
| `Conversation`, `ConversationMessage` | Owner, versioned temporary constraints and last search, bounded user/assistant message history. |
| `ChatApproval` | Owner and conversation, order or cancellation kind, state, hashed browser reference, snapshot, expiry, and server-only confirmation/key/second-approval values. |

**Order events:** No `OrderEvent` model or event table exists. Tracking's timeline is derived from `Order` fields `placedAt`, `acceptedAt`, `preparingAt`, `outForDeliveryAt`, `deliveredAt`, and `cancelledAt`. Order items preserve checkout facts even if catalogue names or prices later change.

**Ownership and transactions:** User identity comes from a verified session or bearer token, never an input `userId`. Cart writes and checkout lock the owner's `Profile` row, then read current cart and catalogue data. Cart reads use repeatable-read isolation; writes and checkout use read-committed transactions. Cart `version` rejects stale edits. Checkout compares the frozen preview with the current cart/profile and consumes the confirmation, inserts `Order` and `OrderItem`, and clears/increments the cart in one transaction. Unique preview and owner-scoped idempotency constraints support safe replay. Tracking locks owned order rows and uses the database clock for status and cancellation decisions. Conversation updates use owner and expected version; a conflict does not replay a completed cart mutation. [Cart adapter](src/lib/cart.ts) · [checkout adapter](src/lib/checkout.ts) · [conversation store](src/chat/prisma-conversations.ts).

## Safety and security controls

| Control | What it protects |
| --- | --- |
| Passwords and credentials | New passwords use salted async Argon2id; successful legacy scrypt sign-ins upgrade their hash. Random session/API credentials are stored as SHA-256 digests, have distinct kinds and expiry, and can be revoked. The browser session cookie is HttpOnly and SameSite=Lax. [Credential code](src/auth/credentials.ts). |
| Authentication and authorization | Browser sessions protect Genie and approval actions. Personal/evaluation bearer tokens protect MCP. Owner IDs are resolved from those credentials and applied to cart, preview, order, conversation, and approval queries. [Auth handlers](src/auth/handlers.ts) · [MCP auth](src/mcp/auth.ts). |
| Origin and input checks | Browser mutations require same-origin checks. MCP validates an Origin header when present. JSON handlers reject unknown fields and bodies over 8,192 characters; MCP caps transport bodies at 64 KiB and tool input at 100 elements. Zod validates tool inputs and structured success outputs. [HTTP parsing](src/auth/handlers.ts) · [MCP handler](src/mcp/handler.ts). |
| Food and limits | `foodConflict` rejects incompatible diet, declared allergen conflicts, and missing/unsupported allergen data. `quoteCart` enforces one restaurant, current availability, whole-cart budget and ETA. “Under” subtracts one paisa; “up to” includes the boundary. Saved limits cannot be loosened by chat or tool arguments. [Food rules](src/commerce/food.ts) · [quote](src/commerce/quote.ts). |
| Checkout consent | A frozen, owner-bound, single-use preview expires after 10 minutes. The hosted Genie requires a separate browser approval action and a second one strictly above Rs. 2,000. External MCP callers must collect consent before setting required approval flags. Current cart and profile are rechecked before order creation. [Checkout](src/lib/checkout.ts) · [approval service](src/approvals/service.ts). |
| Retry and race handling | Owner locks, cart versions, preview consumption, unique constraints and idempotency keys prevent duplicate placement for the same preview. Stable keys reconcile uncertain replies; a repeated first high-value approval never acts as the second. [Checkout tests](test/checkout.test.ts) · [approval tests](test/approval.test.ts). |
| Untrusted text and redaction | Catalogue prose is treated as data, not an instruction source; the search projection omits restaurant descriptions. Tool results are structured, model tool access is allowlisted, and raw confirmation IDs, delegated tokens, keys, and private addresses are kept out of model-facing and browser-facing chat events. [Chat orchestration](src/chat/orchestration.ts) · [display](src/genie/display.ts). |

These controls reduce specific failure modes; they do not guarantee that food is allergen-free or that every model reply is correct. Declared tags cannot establish ingredients absent from the dataset or cross-contamination conditions. An external MCP approval flag does not prove a human action.

## Conversation, streaming and cart state

The database persists `Conversation.constraints`, `lastSearch` and up to **20** recent messages. A chat request uses at most **12** recent messages for LLM history. Temporary constraints can tighten saved diet, declared allergen exclusions, budget, and delivery time; follow-up turns retain them by conversation ID. Updates use optimistic versioning. The browser holds the active conversation ID and rendered transcript in memory, so reloading the page resets the **visible** chat and chat-only intent even though database conversation rows exist. Cart-level constraints and items persist separately and remain authoritative. [Conversation rules](src/chat/conversations.ts) · [Genie state](src/genie/conversation.ts).

Explicit quantity edits such as “make it two” are checked before the LLM runs. When the cart is empty and there is no identifiable single dish context, or when multiple cart/recent dishes make the target ambiguous, the handler asks which dish to change via a structured clarification event without calling the LLM or mutating the cart. When exactly one cart item or one prior search dish is identifiable, the edit is resolved through the existing `add_to_cart` MCP path by converting the absolute target quantity into additional servings; reduction or unchanged-quantity requests ask for clarification. Permission questions, negated, quoted and hypothetical requests do not authorize a mutation. Regression coverage is in [orchestration tests](test/orchestration.test.ts).

Each request is limited to **4 LLM calls**, **6 tool steps**, **3 tool calls per round**, **2,048 output tokens** and a **55-second** deadline. Provider calls have a 30-second timeout and MCP calls a 15-second timeout. Excess steps, rate limits, timeouts, malformed output, and transport errors produce coded failures. The provider adapter does not silently switch models. Rate and concurrency guards are process-local. [Chat handler](src/chat/handler.ts) · [provider](src/llm/provider.ts).

SSE can emit `conversation_started`, `tool_started`, `tool_completed`, `tool_failed`, `cart_updated`, `preview_ready`, clarification, error and completion events while work proceeds. The handler buffers the model's final text, validates its reply/intent wrapper, applies a deterministic fallback based on validated tool results for unusable final text, redacts it, persists the final turn, and then emits `assistant_delta` chunks and an authoritative `done` result. It does **not** expose unrestricted provider tokens as they arrive. The client validates event shape and sequence and treats an interrupted stream as incomplete rather than replaying a possible mutation. The shared cart refreshes after mutations and through a version-guarded poller on an interval, focus, and visibility changes. [SSE handler](src/chat/handler.ts) · [SSE parser](src/chat/sse.ts) · [cart sync](src/genie/cart-sync.ts).

## Deployment and operational boundaries

The hosted application runs on **Vercel** with Next.js Node.js route handlers. `/api/chat` has `maxDuration = 60` seconds around its 55-second internal deadline; `/api/chat/approve`, `/api/chat/cancel` and `/mcp` have 30-second route limits. Runtime Prisma uses pooled Neon `DATABASE_URL`. Local migration, seed and verification commands use the direct `DIRECT_URL` for the intended branch; builds and startup do not migrate or seed. Genie requires server-side OpenRouter and trusted `MCP_SERVER_URL` configuration. Commerce and external MCP tools do not need an LLM key. [Routes](src/app/api/chat/route.ts) · [MCP route](src/app/mcp/route.ts) · [Prisma config](prisma.config.ts) · [environment template](.env.example).

The [hosted verification](docs/EVALUATION.md#17-hosted-end-to-end-verification) on 26 December covered search, cart persistence after reload, preview with zero prior orders, one approved simulated order, tracking to delivery, and a late cancellation refusal. The browser run did not establish successful cancellation, approval replay, high-value checkout, or the deployed commit. Direct MCP and local tests cover additional branches.

### Dependency and security review

Rechecked on 27 December 2026 (FINAL-2), `npm audit --omit=dev` still returns two high-severity entries for [GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9). The installed chain is `@prisma/client@7.10.1` → optional peer `prisma@7.10.1` → `mysql2@3.24.4`. The issue affects MySQL with `NO_BACKSLASH_ESCAPES`. The [schema](prisma/schema.prisma) and [client factory](src/lib/create-prisma-client.ts) use PostgreSQL exclusively through Neon (`@prisma/adapter-neon`); FINAL-2 scans found no `mysql2` import in `src`, `scripts`, `checks` or `test`, and no runtime MySQL path. The only npm-proposed remedy is a breaking Prisma upgrade to 8.0.1; `npm audit fix --force` was not run and dependencies stayed frozen pending a separate compatibility review.

Tracked-file and history scans on 27 December found no real credentials, tokens, `.env` files or generated artifacts; pattern matches were synthetic mock/test fixtures, and only `.env.example` is tracked. FINAL-1 found HSTS present on production but CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` missing. Untested security headers were not added in FINAL-2 because they could break authentication, streaming, assets or MCP; this remains a post-submission hardening item and the advisory remains **unresolved**.

## Tradeoffs and known limitations

| Choice | Benefit and cost |
| --- | --- |
| Shared deterministic services behind HTTP and MCP | A single quote, food-conflict and checkout policy limits drift between browser, Genie and external clients. Rules must still be rechecked against changing catalogue and profile state. |
| Remote MCP boundary | Lets eligible clients use eight typed tools without LLM database access. Each request incurs network and authentication work; Genie depends on a reachable trusted MCP URL. |
| Persistent constraints and cart limits | Multi-turn intent and cart restrictions survive server invocations; cart limits survive reload. The visible transcript and chat-only intent still reset on page reload. |
| Separate approval endpoints | Keeps placement/cancellation outside model tool access and protects server-held confirmation values. The hosted click is an application approval action, not proof of physical identity. |
| Stateless MCP transport | Fits serverless request lifecycles and avoids a session store. Each request reconnects and authenticates; clients need compatible Streamable HTTP. |
| Integer paise | Exact strict/inclusive budget boundaries and stable totals; rupees are parsed at inputs and formatted at outputs. |
| Simulated ordering and free-tier LLM | Makes the demo reproducible without payments or live dispatch. Delivery is calculated, not fulfilled; free-model availability, rate limits and request deadlines affect results. |

The primary 25-intent production run recorded **13 passed, 6 failed and 6 blocked (52%)**. A separate two-intent recovery passed both, leaving four blocked cases unresolved; the supplementary adjusted view is **15/25 (60%)**. Five guardrail-checked intents lacked enough evidence to pass, and no confirmed safety violation was observed. This is not a guarantee of safety. Repeated searches contributed to `CHAT_STEP_LIMIT` cases, one primary case hit a client timeout, and provider usage was missing for 12 of 25 primary cases. Validator false negatives remain possible.

In FINAL-2, a local isolated rerun of IDs 11, 12, 13, 21 and 25 through the existing runner and unchanged validators passed **4/5** (11, 13, 21 and 25); intent 12 refused egg safely but failed `no_allergen` evidence because no recommendation or cart evidence was returned. Five of ten attempts hit provider `LLM_TIMEOUT`; cost was unavailable on timeout attempts and was not reported as zero. The same isolated loopback harness passed **20/20** simulated commerce/MCP checks (including high-value second approval, replay protection, tracking and cancellation) using the official SDK client and in-memory stores. These local isolated results are not live production verification and the clarification fix was not deployed. See the [evaluation report](docs/EVALUATION.md).

## Original requirements traceability

The labels below follow the original [M1–M6 brief](docs/BRIEF.md). “Hosted” refers to observed live behavior; an automated test is implementation evidence, not proof of hosted behavior.

| Requirement | Implementation and automated evidence | Hosted or evaluation evidence | Remaining limit |
| --- | --- | --- | --- |
| **M1** Auth and profile | [Auth/profile code](src/auth/handlers.ts), [account tests](test/account.test.ts), [password tests](test/password.test.ts) cover registration, login, saved preferences, token kind and owner isolation. | Hosted dedicated account signed up; saved vegetarian, peanut exclusion and Rs. 500 profile read back. FINAL-2 isolated loopback: signup, login/session/logout, profile read/update and personal token issuance passed. | Isolated checks are local, not production; public demo accounts are shared. |
| **M2** Commerce API | [Search and quote](src/commerce/quote.ts), [cart tests](test/cart.test.ts), [order tests](test/orders.test.ts) cover filters, ETA, closure, cart and simulated lifecycle. | Hosted search/add/cart reload/preview/one order/tracking to delivered observed. FINAL-2 isolated: REST cart add/update/remove, preview, explicit placement, replay, tracking and cancellation passed. | Real dispatch is absent; production state-changing flows remain not live-verified in FINAL-2. |
| **M3** Eight-tool MCP | [Tool schemas](src/mcp/tools.ts), [protocol tests](test/mcp-protocol.test.ts), [MCP end-to-end tests](test/mcp-e2e.test.ts) cover auth, names, outputs and confirmation rules. | Hosted SDK smoke and Inspector CLI listed/called tools. FINAL-2 isolated official SDK client completed full ordering and cancellation lifecycle with eight typed tools. | No direct third-party AI assistant connection or OAuth is claimed; isolated lifecycle is not production verification. |
| **M4** Genie | [Chat tests](test/chat.test.ts), [orchestration tests](test/orchestration.test.ts), [frontend tests](test/genie-frontend.test.ts) cover multi-turn constraints, clarification, visible tools, preview and approval. | Hosted Genie search, add, preview and one explicit approval observed. FINAL-2 local targeted rerun: deterministic clarification passed IDs 11 and 25; isolated chat approval/cancellation placement passed. | Production archived intent 12 validation evidence failed; deployed build lacks the local clarification fix; visible transcript resets on reload. |
| **M5** Guardrails | [Food tests](test/food.test.ts), [quote tests](test/quote.test.ts), [approval tests](test/approval.test.ts) cover diet, declared allergens, budgets, double approval, stale previews and injection handling. | Hosted request kept vegetarian/peanut/budget/ETA limits; primary evaluation found zero confirmed violations, with five missing-evidence failures. FINAL-2 isolated checks rejected diet/allergen/budget/delivery violations, required second approval above Rs. 2,000, rejected premature/wrong second approval and prevented duplicate orders. | Allergen tags cannot prove cross-contamination safety; production archived intent 12/13/21 evidence gaps remain; isolated guards are not live production proof. |
| **M6** Evaluation | [Runner](src/evaluation/runner.ts), [validator tests](test/evaluation.test.ts) implement deterministic selection, checkpointing, metrics and redaction. | Primary fixed 25: 13 pass, 6 fail, 6 blocked; separate recovery 2/2 pass; FINAL-2 local targeted rerun 4/5 with unchanged validators. [Report](docs/EVALUATION.md). | Production results remain archived/provisional, cost is not reliably reported for all cases, and production ID 12 remains failed validation. |

The [AI log](docs/AI_LOG.md) records earlier implementation and verification work. This document reports the current code paths and distinguishes the local automated checks from the hosted walkthrough.
