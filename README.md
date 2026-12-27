# Twiggy Genie
### AI-Powered Food Commerce over MCP

**Discover. Validate. Approve. Order.**

Developer: **Saksham Ganesh Joshi** | Event: **India AI Open Challenge 2026** | Track: **AI Engineer — Build**

[Live application](https://twiggy-genie-ebon.vercel.app/) · [Genie assistant](https://twiggy-genie-ebon.vercel.app/genie) · [Remote MCP endpoint](https://twiggy-genie-ebon.vercel.app/mcp) · [Architecture](ARCHITECTURE.md)

![Offline checks 401/401 passed](https://img.shields.io/badge/offline%20checks-401%2F401%20passed-32865a)
![MCP 8 tools](https://img.shields.io/badge/MCP-8%20tools-e87916)

Twiggy Genie is an AI-powered food ordering platform that lets users discover meals and manage orders through natural language and external AI assistants via MCP.
Built with Next.js, TypeScript, Prisma and Neon PostgreSQL, it combines real-time AI streaming with structured commerce tools and personalised dietary preferences.
Deterministic guardrails, explicit user approval, high-value second confirmation and replay protection enable safe, user-controlled simulated food ordering.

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

Tools are identity-bound, Zod-validated and return coded errors; invalid credentials return HTTP 401. External clients need Streamable HTTP and a custom `Authorization: Bearer <token>` header; OAuth is not supported. Each request is stateless, must send `Accept: application/json, text/event-stream`, and is capped at 64 KiB. `initialize` is followed by `tools/list` and `tools/call`; GET/DELETE and other methods return HTTP 405. Hosted read-only SDK smoke and MCP Inspector CLI checks exercised the eight tools; no specific third-party assistant connection is claimed.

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

After `initialize`, send `tools/list` and then `tools/call` with the returned tool names and strict input schemas. Keep tokens private; personal tokens are shown once and can be revoked in **Profile → Manage API tokens**. The repository also includes an official SDK Streamable HTTP smoke client:

```bash
BASE_URL=https://twiggy-genie-ebon.vercel.app \
MCP_SMOKE_TOKEN=pat_REPLACE_WITH_YOUR_TOKEN \
npm run mcp:smoke
```

The default smoke mode is non-ordering. `--full-lifecycle` explicitly opts into one simulated order and cancellation and should only be used on an authorized test account; it was exercised in the isolated loopback environment, not against production in FINAL-2.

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

Verified 27 December 2026 after FINAL-2:

| Check | Result |
| --- | --- |
| App tests (`npm test`) | 374/374 passed |
| Data checks (`npm run test:data`) | 27/27 passed |
| Total automated checks | **401/401 passed** |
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

The 374 application tests include four new regression tests for context-free quantity clarification, ambiguous multiple-dish context, and valid contextual quantity edits. The first full run after adding the tests encountered transient local memory pressure under parallel test execution; a clean rerun passed all 374 tests.

### Live AI evaluation

Archived production results remain unchanged:

| Run | Attempted | Passed | Failed | Blocked | Success |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary fixed-25 (production archive) | 25 | 13 | 6 | 6 | **52%** |
| Recovery (IDs 9–10, production) | 2 | 2 | 0 | 0 | 100% (recovery) |
| Recovery-adjusted view (supplementary) | 25 | 15 | 6 | 4 unresolved | **60%** |
| FINAL-2 targeted rerun (local isolated harness) | 5 | 4 | 1 | 0 | **80%** (local only) |

Primary production stays 13/25; the adjusted view adds two recovered cases and leaves four blocked (11, 12, 13, 21) on production. Average archived production latency was **27,800 ms** with **1.24 tool calls** per intent; usage was present for **13 of 25** cases. Five guardrail-checked intents failed for missing evidence; **no confirmed safety violation was observed**, not proof of full compliance. See [docs/EVALUATION.md](docs/EVALUATION.md).

### FINAL-2 targeted rerun and isolated verification

The production deployment does not include the local clarification fix. FINAL-2 reran intents **11, 12, 13, 21 and 25** against an isolated loopback server using the existing runner, unchanged dataset and unchanged validators, with bounded retries (10 total attempts):

- **11 and 25 passed:** deterministic clarification asked which dish to increase to two, made zero LLM requests and mutated no cart or order.
- **13 and 21 passed:** `search_restaurants` evidence satisfied allergen/diet/budget validators on the second attempt.
- **12 failed validation after a safe refusal:** attempt 4 refused egg fried rice because the saved profile excludes egg, and `refuse_or_alternative` passed, but `no_allergen` failed because no recommendation or cart evidence was returned. Attempts 1–3 ended in provider `LLM_TIMEOUT`. This is not a confirmed allergen violation.
- **Provider latency/limits:** 5 of 10 attempts ended in provider `LLM_TIMEOUT`; clean model completions took about 19–35 seconds. Provider-reported cost was `$0` on free-model completions, was recorded as **unavailable** on timeout attempts where usage was missing, and was not applicable to the two zero-LLM clarification cases.

The same isolated environment completed **20/20 simulated commerce and MCP checks** without touching production or a shared database: registration/login/profile, personal token issuance, REST cart add/update/remove, diet/allergen/budget/delivery rejections, unauthenticated `/mcp` 401 Bearer challenge, official SDK discovery of exactly eight typed tools, guarded search/menu/cart/preview, explicit approval, receipt/replay/idempotency, tracking `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, high-value **₹2,058** order requiring a separate second approval (first approval and repeated first approval created no order), wrong second approval and key rejection, foreign-owner isolation, valid MCP ordering plus cancellation, and chat cancellation request/approval. These are **local isolated results, not live production verification**. No payment, courier or real dispatch occurs; fulfilment is simulated.

### Security review notes

- `npm audit --omit=dev` still reports two high-severity entries from the same transitive `mysql2` advisory (`GHSA-f763-mv98-7rv9`) through `prisma@7.10.1` → `mysql2@3.24.4`. The app uses Neon PostgreSQL via `@prisma/adapter-neon`; there are no `mysql2` imports or runtime paths. The only suggested fix is a breaking Prisma 8.0.1 upgrade, so `npm audit fix --force` was not run.
- Tracked-file and history scans found no real credentials, tokens, `.env` files or generated artifacts. Test/script strings matching credential patterns are synthetic mock fixtures; only `.env.example` is tracked.
- FINAL-1 observed HSTS on production but missing CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`. Untested security headers were not added in FINAL-2 to avoid breaking auth, streaming, assets or MCP; this remains a post-submission hardening item.

## 10. Honest Disclosures

- **Simulated commerce.** Orders, delivery and cancellation are simulated from stored ETA and simulation speed; no payment, courier or real dispatch.
- **Declared allergens only.** Checks use declared tags; cross-contamination is not ruled out.
- **Model availability and latency.** Free-tier limits blocked five primary production intents and one primary case timed out. In the FINAL-2 local rerun, 5 of 10 attempts ended in provider `LLM_TIMEOUT`; clean model completions took about 19–35 seconds. Provider availability and latency are external variables.
- **Execution limits.** Requests have bounded calls, steps and deadlines (4 LLM calls, 6 tool steps, 55-second handler deadline, 30-second provider timeout); three primary passes ended with `CHAT_STEP_LIMIT`. Rate guards are process-local.
- **Usage accounting.** Usage was missing for 12 of 25 archived production primary cases; `summary.json` reports $0 while `report.md` shows "API cost: unavailable" (writer defect). FINAL-2 reports timeout-attempt cost as unavailable, not zero.
- **Reload behavior.** Visible chat and chat-only constraints reset on reload; cart persists.
- **Dependency advisory.** Two high-severity `mysql2` entries remain ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9)). Prisma 7.10.1 pulls `mysql2@3.24.4`; the app runs Neon PostgreSQL with no MySQL runtime path. Unpatched; no forced breaking upgrade.
- **Security headers.** Production has HSTS but lacks CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy` (FINAL-1 observation). Not patched in FINAL-2.
- **Unverified production flows.** FINAL-2 did not execute state-changing commerce or MCP orders against shared production; live hosted cancellation success, approval replay, high-value double approval, and the exact deployed commit/build ID remain unverified live. Those flows passed in the isolated loopback harness only. Late hosted cancellation refusal was verified historically.
- **Blocked/unresolved production cases.** Production archived intents 11, 12, 13 and 21 remain unresolved. Local targeted rerun passed 11, 13 and 21; intent 12 refused safely but lacked positive allergen-exclusion recommendation evidence required by the unchanged validator, and intent 25 passed.

Implemented: Sections 2, 4, 6, local pre-LLM quantity clarification guard. Verified locally: 401/401 checks, isolated 20/20 commerce/MCP checks, local targeted rerun 4/5. Verified in production historically/read-only: hosted walkthrough, primary fixed-25, FINAL-1 UI/MCP/SSE probes. Next: owner review and commit, deploy, then rerun live checks and fix remaining production evidence gaps; track Prisma advisory and test security headers separately.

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

In FINAL-2, an OpenCode coding agent (DeepSeek V4.1 Flash) implemented the deterministic context-free quantity clarification guard and regression tests, built an isolated loopback verification harness, reran the targeted evaluation through the existing runner/validators, and updated documentation and the local FINAL-2 report. No staging, commit, push, deployment or submission was performed. Local checks passed for 374 application tests and 27 data tests (401 total). Saksham's review and release decisions remain pending.
