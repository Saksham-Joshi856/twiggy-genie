# Twiggy Genie
### AI-Powered Food Commerce over MCP

**Discover. Validate. Approve. Order.**

Developer: **Saksham Ganesh Joshi** | Event: **India AI Open Challenge 2026** | Track: **AI Engineer — Build**

[Live application](https://twiggy-genie-ebon.vercel.app/) · [Genie assistant](https://twiggy-genie-ebon.vercel.app/genie) · [Remote MCP endpoint](https://twiggy-genie-ebon.vercel.app/mcp) · [Architecture](ARCHITECTURE.md)

![Offline checks 385/385 passed](https://img.shields.io/badge/offline%20checks-385%2F385%20passed-32865a)
![MCP 8 tools](https://img.shields.io/badge/MCP-8%20tools-e87916)

## 1. Executive Summary

Twiggy Genie is an MCP-powered conversational food commerce platform. Customers describe what they want in natural language, while compatible external AI clients can call the same commerce tools through a remote MCP endpoint.

A recommendation alone does not guarantee price, dietary compatibility, delivery limits or authorized purchase. Twiggy Genie links natural-language reasoning to shared deterministic commerce services through MCP.

Users can discover food, apply restrictions, compare budgets, manage a cart, preview, authorize and track a simulated delivery.

**AI interprets. Code validates. Humans authorize.**

## 2. High-Impact Features

### Natural-Language Food Discovery
Users combine dish, spice, diet, allergen, budget and ETA limits in one request, e.g. "spicy vegetarian under Rs. 300, no peanuts, within 25 minutes."

### Remote MCP Commerce Interface
Eight authenticated MCP tools expose search, menu, cart, preview, order, tracking and cancellation over Streamable HTTP.

### Deterministic Dietary and Budget Enforcement
Shared services enforce food conflicts, paise budgets and delivery limits; model text cannot widen them.

### Persistent Conversational Constraints
Temporary chat constraints and saved preferences carry into follow-up turns; cart limits survive reloads.

### Human-Controlled Checkout
Frozen previews and explicit hosted approval gate orders; totals above Rs. 2,000 need a second approval.

### Transaction Integrity
Cart versions, owner-scoped queries, single-use previews and idempotency keys stop stale edits and duplicates.

### Observable AI Execution
Visible MCP events stream during chat; validated replies replace unusable model text.

### Simulated Delivery Lifecycle
Simulated orders move from placed to delivered; cancellation closes when preparation starts.

## 3. Business Value and Differentiation

| Capability | Conventional approach | Twiggy Genie | Potential business value |
| --- | --- | --- | --- |
| Food discovery | Manual filters | One request across saved and temporary constraints | Less manual search |
| Dietary personalization | Profile tags per screen | Shared rules across search, cart, checkout | Consistent constraints |
| AI assistant interoperability | Platform-specific UI/APIs | Eight typed tools on one authenticated MCP endpoint | Faster AI integration |
| Transaction validation | Channel trusts submitted data | Server rechecks catalogue, cart, profile and preview | Fewer stale orders |
| Human authorization | Approval inside checkout | Preview approval separate from model access; second approval above Rs. 2,000 | Clearer transaction control |
| Duplicate-order prevention | Retry behavior varies | Idempotent placement, consumed previews, cart versions | Safer retries |
| Execution transparency | Final answer or hidden tools | Visible MCP events and validated, redacted replies | Easier troubleshooting |

Potential benefits, not measured results.

## 4. Commerce Trust Rules and Invariants

| Trust rule | Enforcement | Protection |
| --- | --- | --- |
| Integer money | Parse rupees once; totals in paise | Exact totals and boundaries |
| Dietary compatibility | `foodConflict` checks saved/narrowed diet everywhere | Incompatible items rejected |
| Declared allergen exclusions | Reject prohibited declared tags and missing data | Declared-tag filtering only |
| Budget enforcement | `quoteCart` enforces strict "under" and inclusive "up to" | Rs. 299.99 cap for "under Rs. 300" |
| Delivery-time constraints | ETA includes prep and travel; saved/temporary limits apply | Over-limit carts rejected |
| User ownership | Verified session/bearer identity; owner-scoped queries | No cross-user access |
| Single-restaurant cart | `quoteCart` rejects mixed, closed or unavailable items | One open restaurant per cart |
| Frozen order preview | 10-minute preview; checkout rechecks cart, profile and prices | Changed terms need fresh review |
| Human approval | Allowlist excludes `place_order`/`cancel_order`; separate approval API calls them | Model cannot order alone |
| High-value double approval | Separate second action strictly above Rs. 2,000 | Rs. 2,000.01 needs two approvals |
| Idempotent placement | Stable key, consumed preview, unique constraints | Identical retries return one order |
| Prompt-injection resistance | Catalogue prose as data; allowlisted tools; validated output | Injected text grants no access |

External MCP clients must collect real consent before setting `approved` or `confirmed`; the flag cannot prove a person clicked. Hosted Genie uses a separate browser approval boundary; declared tags cannot guarantee allergen-free food or injection immunity.

## 5. System Architecture

```mermaid
flowchart LR
    U["User"] --> UI["Genie web interface"]
    UI --> CHAT["Authenticated chat API"]
    CHAT --> ORCH["LLM orchestration"]
    ORCH -->|"bounded prompt and tool schemas"| LLM["OpenRouter LLM"]
    LLM -->|"tool proposals and text"| ORCH
    ORCH --> CLIENT["Remote MCP client"]
    EXT["External MCP client"] -->|"Bearer token"| MCP["Remote MCP server /mcp"]
    CLIENT -->|"short-lived owner token"| MCP
    MCP --> SVC["Shared commerce services"]
    SVC --> ORM["Prisma"]
    ORM --> DB["Neon PostgreSQL"]
    UI --> PREVIEW["Order preview"]
    PREVIEW --> HUMAN["Explicit human approval"]
    HUMAN --> APPROVAL["Authenticated approval API"]
    APPROVAL -->|"place, cancel, track"| CLIENT
```

The LLM proposes tool calls but has no database credential or Prisma/Neon access. Its allowlist excludes `place_order` and `cancel_order`. After approval, a separate API verifies owner, origin, preview and stage, then calls MCP with server-held confirmations. Genie and external clients share the deterministic services.

| Layer | Technology |
| --- | --- |
| Web | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Data | Neon PostgreSQL, Prisma 7 Neon adapter |
| MCP and validation | MCP TypeScript SDK, Zod 4 |
| AI | OpenRouter native tool calling and streaming |
| Hosting | Vercel |

See [ARCHITECTURE.md](ARCHITECTURE.md) for diagrams, data model, security and deployment boundaries.

## 6. Remote MCP Tools

Endpoint: `https://twiggy-genie-ebon.vercel.app/mcp`. It uses **Streamable HTTP** with stateless JSON responses and **Bearer-token authentication**. Create a 30-day `pat_` token in **Profile → Manage API tokens**, or a one-hour `eval_` token via `POST /api/eval/token` with `diet`, `allergens`, `city` and `budget` fields (fresh user per request).

Tools are identity-bound, Zod-validated and return coded errors; invalid credentials return HTTP 401. External clients need Streamable HTTP and a custom authorization header; OAuth is not supported. SDK smoke and MCP Inspector CLI exercised hosted tools; no third-party assistant connection is claimed.

| Tool | Responsibility | Operation type |
| --- | --- | --- |
| `search_restaurants` | Find eligible restaurants and dishes | Read |
| `get_menu` | Return an eligible menu | Read |
| `add_to_cart` | Add eligible dish to cart | Write |
| `view_cart` | Read owner cart and limits | Read |
| `preview_order` | Return frozen preview | Write preview |
| `place_order` | Place one idempotent order from approved preview | Write order |
| `track_order` | Return owned order status and timeline | Read/status advance |
| `cancel_order` | Cancel eligible order before preparation | Write status |

Connection example (placeholder token):

```bash
export TWIGGY_TOKEN='pat_REPLACE_WITH_YOUR_TOKEN'
curl -sS https://twiggy-genie-ebon.vercel.app/mcp \
  -H "Authorization: Bearer $TWIGGY_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"readme-example","version":"1.0.0"}}}'
```

After `initialize`, send `tools/list`. Keep tokens private.

## 7. Golden Demo Scenario

Hosted verification on 26 December 2026 used a dedicated account (Rs. 500 budget, vegetarian, peanut exclusion). The user asked:

> Find spicy vegetarian food under Rs. 300 without peanuts, delivered within 25 minutes.

**Verified recommendation:** Mysore Masala Dosa (Regular), Sweet Corner 85 — **Rs. 272**, **20-minute ETA**, **spice 4/5**, vegetarian, **no declared peanut allergen**.

1. User enters the request.
2. Genie calls `search_restaurants`.
3. Deterministic services filter current catalogue data.
4. User requests the dish.
5. Persistent cart updates.
6. Preview shows item, total, ETA, one required approval.
7. Order list shows **zero orders before approval**.
8. User approves; **one simulated order** is created and cart empties.
9. Tracking reaches `DELIVERED`.

Strict "under Rs. 300" became a **Rs. 299.99** cap, leaving **Rs. 27.99**. The cart survived reload; visible chat reset. A later cancellation returned `TOO_LATE_TO_CANCEL` after preparation started. Hosted cancellation success, approval replay and high-value checkout were not exercised. No payment or real dispatch occurred.

## 8. Local Setup and Quick Start

<a id="local-development"></a>

### Prerequisites

- Node.js 24.7.0+ (24.x) and npm.
- Development Neon branch with pooled/direct URLs.
- Organizer v1 dataset at `data/raw/twiggy_genie_v1/` (not committed).

Never run these setup commands against production.

### Install and run

```bash
git clone https://github.com/Saksham-Joshi856/twiggy-genie.git
cd twiggy-genie
npm ci
cp .env.example .env
# Fill .env with development-branch values before continuing.
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npm run db:check
npm run db:seed
npm run db:verify
npm run dev
```

`migrate deploy` applies eight migrations; seeding is explicit. `db:check` tests connections; `db:verify` compares stored and official catalogues. Open `localhost:3000` and `/genie`; data features need DB, OpenRouter and MCP settings. Production uses `npm run db:release`; builds never migrate or seed. Depends on Neon, OpenRouter and Vercel.

### Environment variables

Copy [.env.example](.env.example) to `.env`; never commit `.env` or `.env.release`.

| Variable | Placeholder example | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `<pooled-development-neon-url>` | Pooled runtime (development) |
| `DIRECT_URL` | `<direct-development-neon-url>` | Direct Prisma/seed/checks |
| `LLM_PROVIDER` | `openrouter` | Genie provider |
| `LLM_API_KEY` | `<openrouter-api-key>` | Server-side API key |
| `LLM_MODEL` | `nvidia/nemotron-3.5-super-vl:free` | Genie model |
| `MCP_SERVER_URL` | `http://127.0.0.1:3000/mcp` | Server-side MCP URL for Genie; HTTPS live endpoint in production |

### Demo accounts

`npm run db:seed:demo` creates shared fictional test accounts on a development database. Any visitor can change them.

| Email | Password | Starting profile |
| --- | --- | --- |
| `aarav@twiggy.test` | `Demo-Masala-300` | Bengaluru, vegetarian, peanut excluded, Rs. 300 |
| `meera@twiggy.test` | `Demo-Millet-500` | Pune, Jain, dairy excluded, Rs. 500 |

## 9. Verification and Evaluation

### Automated checks

Verified 27 December 2026:

| Check | Result |
| --- | --- |
| App tests (`npm test`) | 358/358 passed |
| Data checks (`npm run test:data`) | 27/27 passed |
| Total automated checks | **385/385 passed** |
| Typecheck (`npm run typecheck`) | Passed |
| Lint (`npm run lint`) | Passed |
| Production build (`npm run build`) | Passed |

Reproduce offline:

```bash
npm test
npm run test:data
npm run typecheck
npm run lint
npm run build
```

### Live AI evaluation

| Run | Attempted | Passed | Failed | Blocked | Success |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary fixed-25 | 25 | 13 | 6 | 6 | **52%** |
| Recovery (IDs 9–10) | 2 | 2 | 0 | 0 | 100% (recovery) |
| Recovery-adjusted view | 25 | 15 | 6 | 4 unresolved | **60%** |

Primary stays 13/25; the adjusted view adds two recovered cases and leaves four blocked (11, 12, 13, 21). Average: **1.24 tool calls**, **27.8 seconds** per intent; usage present for **13 of 25** cases. Five guardrail-checked intents failed for missing evidence; **no confirmed safety violation was observed**, not proof of full compliance. See [docs/EVALUATION.md](docs/EVALUATION.md).

## 10. Honest Disclosures

- **Simulated commerce.** Orders, delivery and cancellation are simulated; no payment or courier.
- **Declared allergens only.** Checks use declared tags; cross-contamination is not ruled out.
- **Model availability.** Free-tier limits blocked five primary intents; one timed out.
- **Execution limits.** Requests have bounded calls, steps and deadlines; three primary passes ended with `CHAT_STEP_LIMIT`. Rate guards are process-local.
- **Usage accounting.** Usage was missing for 12 of 25 primary cases; `summary.json` reports $0 while `report.md` shows "API cost: unavailable" (writer defect).
- **Reload behavior.** Visible chat and chat-only constraints reset on reload; cart persists.
- **Dependency advisory.** Two high-severity `mysql2` entries remain ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9)). Prisma 7.10.1 pulls `mysql2@3.24.4`; the app runs Neon PostgreSQL with no MySQL runtime path. Unpatched.
- **Unverified hosted flows.** Hosted cancellation success, approval replay, high-value double approval and the deployed commit remain unverified; late cancellation refusal was verified.
- **Blocked cases.** Intents 11, 12, 13 and 21 remain unresolved.

Implemented: Sections 2, 4, 6. Verified: offline checks, hosted walkthrough, fixed-25. Next: recovery, hosted replay/cancellation, usage capture, Prisma review.

## 11. Documentation References

| Document | Description |
| --- | --- |
| [README.md](README.md) | Product overview, setup and results. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Diagrams, data model and security. |
| [docs/EVALUATION.md](docs/EVALUATION.md) | Methodology, results, metrics and limits. |
| [docs/AI_LOG.md](docs/AI_LOG.md) | AI assistance, decisions and verification. |
| [docs/BRIEF.md](docs/BRIEF.md) | Original challenge brief. |
| [docs/EXECUTION.md](docs/EXECUTION.md) | Historical checklist and checkpoints. |

### AI use

Codex, Freebuff, Antigravity and v0 assisted with implementation, tests and docs; Saksham Ganesh Joshi reviewed the work and controlled commits, deployment and simulated approvals. See [docs/AI_LOG.md](docs/AI_LOG.md).

On the local `redesign/ui-v2` branch, Codex implemented the UI-1A navigation and homepage using Saksham’s existing mascot. Ask Genie carries a draft through sign-in for review in the composer. Only an explicit send starts chat. Local checks passed for 363 application tests and 27 data tests. The submitted revision’s results above remain historical. Saksham reviewed UI-1A at `b3b3a56`.

Codex implemented UI-1B catalogue discovery, responsive filters, dish cards, ordering steps, MCP guidance and footer. Local checks passed for 367 application tests and 27 data tests. Browser checks used local catalogue data and simulated sessions and carts. Saksham reviewed and committed UI-1B at `891c50a`.

Freebuff implemented UI-3, the Genie chat and order workspace redesign: welcome view, editable preferences, recommendation and tool cards, read-only shared-cart summary, approval cards, receipts, tracking and cancellation. Local checks passed for 370 application tests and 27 data tests. Mocked browser flows covered single and two-step approvals, tracking, cancellation, stop and error recovery. Saksham reviewed and committed UI-3 at `5fda7e9`.

Freebuff completed UI-4, the final integration and release-readiness audit, on `redesign/ui-v2` without backend changes. CSS-only fixes keep the Genie composer visible at 1024×768, raise mobile form text to 16px and darken the success green to meet AA contrast. Local checks passed for 370 application tests and 27 data tests. Screenshots are in ignored `artifacts/ui-4/`. A limited read-only local Genie smoke test returned a real recommendation and changed no cart or order. UI-4 awaits owner review and has not been deployed.
