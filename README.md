# Twiggy Genie

**[Live application](https://twiggy-genie-ebon.vercel.app/) · [Source repository](https://github.com/Saksham-Joshi856/twiggy-genie) · [Remote MCP endpoint](https://twiggy-genie-ebon.vercel.app/mcp)**

Twiggy Genie is an MCP-powered food commerce demo. People can browse a six-city menu in the web app or ask Genie to find food, add a dish to a shared cart, and prepare a simulated order. An assistant with a compatible remote MCP client can use the same eight commerce tools. The product is for customers whose diet, declared allergen, budget, and delivery-time limits must carry through discovery and checkout.

A language model can interpret a request, but its prose cannot establish current prices, availability, or checkout safety. Shared commerce services enforce those rules against saved preferences and current catalogue data. A mistaken suggestion should not become an order: a preview shows the actual cart, total, ETA, and address before a separate human approval action can place it. Ordering and delivery are simulated; there is no payment or restaurant dispatch.

## What is implemented

| Area | Implemented behavior | Implementation evidence |
| --- | --- | --- |
| Accounts | Registration, sign-in, saved address, city, diet, declared allergen exclusions, default budget, delivery limit, and personal API tokens | [Account tests](test/account.test.ts), [profile route](src/app/api/profile/route.ts) |
| Discovery | Restaurant and menu search by cuisine, dish, rating, diet, spice, price, and total ETA; closed restaurants and incompatible dishes are excluded | [Search service](src/commerce/restaurants.ts), [data checks](checks/) |
| Commerce | Persistent owner-scoped cart, current quote, preview, explicit approval, separate second approval strictly above Rs. 2,000, idempotent placement, tracking, and cancellation eligibility checks | [Cart tests](test/cart.test.ts), [checkout tests](test/checkout.test.ts), [approval tests](test/approval.test.ts) |
| MCP | Authenticated remote Streamable HTTP server with eight typed tools and per-user bearer credentials | [Tool definitions](src/mcp/tools.ts), [protocol tests](test/mcp-protocol.test.ts) |
| Genie | OpenRouter native tool calling, streaming chat, visible MCP tool activity, multi-turn constraints, recommendation cards, shared cart, preview, and approval cards | [Chat handler](src/chat/handler.ts), [Genie page](src/app/genie/page.tsx), [streaming tests](test/streaming.test.ts) |
| Evaluation | Offline application and catalogue checks plus a live intent runner with separate primary and recovery artifacts | [Evaluation runner](scripts/eval.ts), [evaluation report](docs/EVALUATION.md) |

The implementation references above show what the code supports. The hosted demonstration below verifies a narrower path. It did not demonstrate successful cancellation, high-value double approval, or approval replay.

## Hosted demonstration

On 26 December 2026, a dedicated test account on the [live site](https://twiggy-genie-ebon.vercel.app/) had a saved **Rs. 500** budget, vegetarian diet, and peanut exclusion. The user asked:

> Find spicy vegetarian food under Rs. 300 without peanuts, delivered within 25 minutes.

Genie's real `search_restaurants` call returned **Mysore Masala Dosa (Regular)** (D2114) from **Sweet Corner 85** (R085): **Rs. 272**, **20-minute ETA**, **spice 4/5**, vegetarian, and **no declared peanut allergen**. “No declared” describes the catalogue tags; it is not a cross-contamination guarantee.

The observed sequence was **Search → Add → live cart → Preview → human approval → simulated order → Tracking**. After the add, strict “under Rs. 300” became an effective inclusive cart cap of **Rs. 299.99**, with **Rs. 27.99** remaining. The cart and its limits survived a page reload. The visible chat transcript and chat-level intent reset on reload. Preview showed the correct item, total, ETA, and one required approval; `GET /api/orders` showed **zero orders before approval**. One approval placed a simulated order; the order list then showed **exactly one order**, and the cart emptied. Tracking later showed `DELIVERED`. A later cancellation request returned `TOO_LATE_TO_CANCEL`, as preparation had started.

The [hosted verification results](docs/EVALUATION.md#17-hosted-end-to-end-verification) summarize the browser run. Successful cancellation and approval replay were not tested in that workflow.

## Architecture

~~~mermaid
flowchart LR
    U["User / browser"] --> UI["Next.js Genie interface"]
    UI --> CHAT["Authenticated chat API"]
    CHAT --> LLM["OpenRouter LLM"]
    CHAT --> CLIENT["MCP client"]
    X["External MCP client with bearer token"] --> SERVER["Remote MCP server /mcp"]
    CLIENT --> SERVER
    SERVER --> TOOLS["Eight MCP tools"]
    TOOLS --> SVC["Shared commerce services"]
    SVC --> ORM["Prisma"]
    ORM --> DB["Neon PostgreSQL"]
    UI --> REVIEW["Order preview shown to user"]
    REVIEW --> APPROVAL["Explicit human approval boundary"]
    APPROVAL --> APPROVEAPI["Authenticated approval API"]
    APPROVEAPI --> CLIENT
~~~

Genie and external clients call the same MCP commerce tools. The model can search, read menus and carts, add to the cart, preview, and track; its general chat tool allowlist excludes `place_order` and `cancel_order`. The browser approval action goes through the authenticated approval API, which holds confirmation data server-side and calls MCP after checking the current cart and profile. Cancellation also needs an explicit approval action. The browser does not send prices, confirmation IDs, or MCP credentials. See [ARCHITECTURE.md](ARCHITECTURE.md) for the data model and trust boundaries.

## Remote MCP server

Connect an MCP client that supports **Streamable HTTP** and a custom bearer header to `https://twiggy-genie-ebon.vercel.app/mcp`. Every request needs `Authorization: Bearer <token>`. A signed-in user can create a 30-day `pat_` personal token in **Profile → Manage API tokens**. For an isolated evaluator identity, `POST /api/eval/token` accepts a profile and returns a one-hour `eval_` token. Each valid evaluation-token request creates a new user. Browser session cookies are not MCP credentials; missing, expired, revoked, or wrong-kind tokens return HTTP 401. Keep tokens private.

The evaluation-token contract is:

~~~json
{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}
~~~

Here is a local PowerShell connection check after starting the app. It creates one evaluation user in the configured development database and keeps the token in the current shell:

~~~powershell
$base = 'http://localhost:3000'
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}'
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile).token
$headers = @{ Authorization = "Bearer $token"; Accept = 'application/json, text/event-stream' }
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"readme-check","version":"1.0.0"}}}'
Invoke-WebRequest -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","method":"notifications/initialized"}' | Out-Null
Invoke-RestMethod -Method Post -Uri "$base/mcp" -Headers $headers -ContentType 'application/json' -Body '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
~~~

For a third-party client, set the server URL to the live `/mcp` endpoint and configure the same bearer header. Exact configuration syntax varies. The [SDK smoke script](scripts/mcp-smoke.ts) and MCP Inspector CLI have been used against the hosted endpoint; no direct connection from Claude, Cursor, or ChatGPT is claimed. A client must support a static authorization header; this server does not implement OAuth.

| Tool | Operation and important inputs | Safety and approval |
| --- | --- | --- |
| `search_restaurants` | Read. Optional city, cuisine, dish name, rating, spice, diet, allergens, budget, mode (`under` or `upTo`), ETA, quantity, and paging | Saved profile limits can only be narrowed; results use current eligible dishes and declared allergen tags. |
| `get_menu` | Read. `restaurantId`, optional limit and offset | Menu is scoped to the authenticated user's saved diet and exclusions; catalogue prose is data, not instructions. |
| `add_to_cart` | Write. `dishId`, quantity, optional narrower budget, ETA, diet, and allergens | Quotes the proposed cart before mutation; rejects incompatible, unavailable, or over-limit items. No order is placed. |
| `view_cart` | Read. No inputs | Returns only the authenticated owner's persisted cart and effective limits. |
| `preview_order` | Write preview. Optional `cartVersion` | Rechecks the cart and produces an owner-bound, short-lived confirmation ID; creates no order. |
| `place_order` | Write. `confirmationId`, `approved: true`, `idempotencyKey`, optional `secondApprovalId` | Requires approval of the actual preview, a valid unexpired confirmation, and current cart/profile rechecks. Strictly above Rs. 2,000, the first call returns `confirm_again`; a separate second approval is required. Reuse the same key on retries. Genie invokes this only through its approval API. |
| `track_order` | Read. `orderId` | Returns only an owned order's simulated status and timeline. |
| `cancel_order` | Write. `orderId` and `confirmed: true` | Requires explicit intent to cancel that order; permitted only before preparation starts. Genie invokes this only through its approval API. |

The [MCP schemas](src/mcp/tools.ts) define exact accepted types and limits. External clients are responsible for collecting genuine human approval before setting `approved` or `confirmed`.

## Technology

| Layer | Used here |
| --- | --- |
| Web | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Data | PostgreSQL on Neon, Prisma 7 with Neon adapter |
| Tools and validation | Official Model Context Protocol TypeScript SDK, Zod 4 |
| AI | OpenRouter API with native tool calls and streaming |
| Hosting | Vercel |

Versions and scripts come from [package.json](package.json). The app uses Node.js **24.7.0 or newer within 24.x**.

## Local development

Prerequisites: Node.js 24.7.0+ (24.x), npm, a **development** Neon PostgreSQL branch with both pooled and direct connection strings, and the organizer's v1 dataset for seeding and `test:data`. The dataset is not committed. Place extracted files at:

~~~text
data/raw/twiggy_genie_v1/
  restaurants.json
  dishes.json
  intents.json
~~~

Clone, install, and prepare a local environment file:

~~~powershell
git clone https://github.com/Saksham-Joshi856/twiggy-genie.git
Set-Location twiggy-genie
npm ci
Copy-Item .env.example .env
~~~

Fill `.env` with development-branch settings as described below. Before any database write, verify the actual branch in Neon and ensure `DATABASE_URL` and `DIRECT_URL` point to the **same development database**. Do not use the production branch for these commands. Then run:

~~~powershell
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npm run db:check
npm run db:seed
npm run db:verify
npm run dev
~~~

`npm ci` also generates Prisma Client through `postinstall`; the explicit generate command above is useful after migrations. The eight committed migrations are applied by `migrate deploy`; the seed is an explicit catalogue import and does not run during installation, build, or startup. `db:check` tests both connection roles; `db:verify` compares the stored catalogue with the local official files. Open `http://localhost:3000` and `http://localhost:3000/genie`. The homepage can load without a database, but search and account features need it. Genie additionally needs the LLM and MCP settings below.

For a development check, run:

~~~powershell
npm test
npm run test:data
npm run lint
npm run typecheck
npm run build
~~~

`npm test` is offline and needs no raw dataset. `npm run test:data` needs the three official v1 files. `npm run eval` runs **live** LLM requests by default and can create evaluation users; review [Evaluation](#testing-and-evaluation) before using it. A dry run is available with `npm run eval -- --dry-run --fixed-25 --output-dir eval-runs/selection` and makes no network or LLM requests. Production migrations and seeding use a separate, explicit [release script](scripts/release-db.ts). Keep development commands on a development branch.

### Environment variables

Copy [.env.example](.env.example) and fill values locally; it contains no secret values. Do not commit `.env` or `.env.release`.

| Variable | Requirement | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Required for data-backed routes | Pooled Neon PostgreSQL connection used by the application runtime. |
| `DIRECT_URL` | Required for Prisma CLI, seed, and connection check | Direct Neon connection to the same database. Keep it on the operator machine for release commands. |
| `LLM_PROVIDER` | Required for Genie | Set to `openrouter`; this is the supported provider. |
| `LLM_BASE_URL` | Optional for Genie | Defaults to `https://openrouter.ai/api/v1`. |
| `LLM_API_KEY` | Required for Genie | Private server-side OpenRouter API key. |
| `LLM_MODEL` | Required for Genie | OpenRouter model ID. The primary checkpoint records `nvidia/nemotron-3.5-super-vl:free`. |
| `MCP_SERVER_URL` | Required for Genie | Trusted server-side `/mcp` URL. Use `http://127.0.0.1:3000/mcp` locally or the HTTPS live endpoint in production. |
| `ORDER_SIMULATION_SPEED` | Optional | New order lifecycle speed; `1` is real-time simulation, `10` is a faster demo. |
| `BASE_URL` | Optional for smoke/eval scripts | Target origin when running scripts; a live eval defaults to the production URL if unset. |
| `MCP_SMOKE_TOKEN`, `MCP_SMOKE_TIMEOUT_MS` | Optional for MCP smoke script | Existing bearer credential and connection timeout for that script. |

### Public demo accounts

The explicit demo seed creates these **shared, fictional** accounts. They are for testing only; any visitor can change their carts and profiles. Use a private registration for your own work.

| Email | Public demo password | Starting profile |
| --- | --- | --- |
| `aarav@twiggy.test` | `Demo-Masala-300` | Bengaluru, vegetarian, peanut excluded, Rs. 300 |
| `meera@twiggy.test` | `Demo-Millet-500` | Pune, Jain, dairy excluded, Rs. 500 |

The accounts are created only when the [demo seed](scripts/seed-demo.ts) is explicitly run on a target database.

## Testing and evaluation

On 26 December 2026, **358/358 application tests** and **27/27 official-data checks** passed. The full `npm run typecheck` (route generation and TypeScript), lint, and production build also passed. These 385 automated checks cover commerce, ownership, MCP, Genie, evaluation logic, and catalogue integrity. Live model performance is measured separately.

On 27 December 2026 the interface restyling described in the [AI log](docs/AI_LOG.md) was re-checked on the completed tree: `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` all passed. The suite total is unchanged at 358. The styling work altered no test-covered behavior, and the one type and React lint error it introduced in the checkout preview countdown was fixed before this run.

The [provisional evaluation report](docs/EVALUATION.md) lists the outcomes for the fixed primary set (IDs 1–25 of 40 supplied intents) and a separate recovery of two blocked cases. The primary denominator stays at 25.

| Run | Attempted | Passed | Failed | Blocked | Success |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary fixed-25 | 25 | 13 | 6 | 6 | **52% official** |
| Separate recovery (IDs 9 and 10) | 2 | 2 | 0 | 0 | 100% of recovery attempts |
| Supplementary view of original 25 after recovery | 25 | 15 | 6 | 4 unresolved | 60% recovery-adjusted |

The primary run averaged **1.24 tool calls** and **27.8 seconds** per attempted intent. Its reported cost was **$0**, but usage data covered only **13 of 25** cases, so usage accounting is incomplete. Five guardrail-checked intents failed validation for missing evidence; **no confirmed safety violation was observed**. That observation does not establish full safety compliance. Recovery leaves intents **11, 12, 13, and 21** unresolved.

See the [primary results](docs/EVALUATION.md#8-complete-25-intent-results-table), [recovery results](docs/EVALUATION.md#13-recovery-results), and [reproduction instructions](docs/EVALUATION.md#21-reproduction-commands). Three of the 13 primary passes met their validators but reached the chat step limit before completion. The report includes source hashes. Raw runs and screenshots are kept locally.

## Known limits

- **Unresolved dependency advisory.** `npm audit --omit=dev` reported two high-severity entries for one [mysql2 SQL injection advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9). Prisma 7.10.1 brings in `mysql2@3.24.4`. The application uses only PostgreSQL through the Neon adapter. No MySQL runtime path was found. The dependency remains unpatched. See the [dependency review](ARCHITECTURE.md#dependency-review).
- Free-model rate limits blocked five primary intents; one more timed out. Repeated searches can exhaust chat steps, and the request has a deadline.
- Some validator failures may be false negatives when replies lack machine-readable completion or clarification evidence. Missing evidence is still counted as a failure.
- Allergen rules use **declared tags**. Missing or undeclared cross-contamination information cannot support an absence claim.
- Orders, delivery status, and cancellation are simulated. Hosted successful cancellation and hosted approval replay were not shown in the 26 December workflow.
- The visible Genie transcript and chat-only constraints reset after reload; the cart and its stored constraints persist.
- Approval rate limiting is per process rather than distributed.

## Documentation and AI use

- [Architecture and data model](ARCHITECTURE.md)
- [Original challenge brief and contract](docs/BRIEF.md) · The [organizer’s rules](https://acciojob.com/aiopen/rules) give the submission cutoff as **26 December 2026, 11:59 PM IST**, one day earlier than the transcribed brief.
- [Historical execution checklist](docs/EXECUTION.md)
- [AI use and verification log](docs/AI_LOG.md)
- [Provisional evaluation report](docs/EVALUATION.md)

Codex, Freebuff, and Antigravity assisted with planning, implementation, tests, debugging, and documentation. v0 generated the initial discovery redesign. Saksham reviewed the work and controlled deployment and transaction approvals. The [AI log](docs/AI_LOG.md) distinguishes development assistance from Genie's runtime OpenRouter calls and records which checks were automated or performed by the owner.

The interface was then restyled in five visual-only phases on 26–27 December 2026: design tokens and typography, the hero and discovery surfaces, Genie chat, the cart, checkout, and orders drawers, and finally the account dialog with a contrast and narrow-screen pass. The colour tokens were kept, and no API route, MCP tool, guardrail, confirmation-ID rule, expiry timer, or component handler changed. Each phase, its display-only additions, and the checks that followed are recorded in the [styling review entries](docs/AI_LOG.md#26-december-2026--styling-review--phases-15) of that log.
