# Twiggy Genie · AI Engineer Build · Round 2

This is the project brief transcribed from the participant portal. Personal
dashboard information and unrelated event promotions are omitted.

## Goal

In 2026 India's food apps opened their platforms to AI assistants. Users
order from Claude, ChatGPT or Gemini, and the app exposes its catalogue,
cart and orders as MCP tools. Twiggy, a food delivery app in six cities,
wants the same. A user should be able to say

> order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian

in any MCP-capable assistant or in Twiggy's own chat, and the agent should
get it right, safely, every time.

Build three pieces.

1. **Twiggy Commerce API** with restaurants, menus, carts, orders and an
   order-status simulator. Seed it from the supplied dataset.
2. **Twiggy MCP server** using remote Streamable HTTP with per-user authentication.
3. **Genie web app** with streaming chat, visible tool calls and a live cart.

Any stack and AI tools are allowed. The suggested options include Next.js
or React, Node or FastAPI, PostgreSQL or MongoDB, the official TypeScript or
Python MCP SDK and an LLM with tool calling.

## Supplied data

The v1 dataset contains 120 restaurants in six cities and 3,000 dishes as
JSON and CSV. It includes cuisine, dietary classification, Jain suitability,
spice, allergens, price, prep time, ratings and location. Keep official IDs.
Use the 40 sample intents and expected outcomes for evaluation. Some
restaurant descriptions contain prompt injections.

## Required external contract

`POST /api/eval/token` must create a fresh user from a JSON profile on every
valid request. This is an example body.

```json
{"diet":"veg","allergens":["peanut"],"city":"Pune","budget":500}
```

The four diet values are `veg`, `jain`, `eggetarian` and `nonveg`. Return
`{"token":"..."}` and accept that token as a per-user bearer credential at
`/mcp`. Document token acquisition in the README.

| Exact MCP tool name | Purpose |
| --- | --- |
| `search_restaurants` | Discover eligible restaurants |
| `get_menu` | Retrieve menu information |
| `add_to_cart` | Add an eligible dish |
| `view_cart` | Read the authenticated user's cart |
| `preview_order` | Return an order preview and a confirmation ID |
| `place_order` | Require the valid, unexpired confirmation ID |
| `track_order` | Retrieve order status |
| `cancel_order` | Cancel an eligible order |

These names override illustrative names in any implementation guide. The
portal specifies the confirmation ID requirement but leaves tool argument
spelling and additional internal HTTP routes to the implementation.

## Mandatory requirements

- **M1 · Auth and profile.** Sign up and log in. Save address, diet,
  allergens and default budget. Every cart and order belongs to one user.
- **M2 · Commerce API.** Search with cuisine, veg, price, rating and delivery
  ETA filters. ETA includes preparation and distance-based travel. Provide
  menus, carts and a simulator with the lifecycle
  `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.
  Closed restaurants cannot take orders.
- **M3 · MCP server.** Expose the eight tools with typed input and output
  schemas and per-user authentication. Demonstrate from a real client such
  as MCP Inspector, Claude Desktop or Cursor. Placement must never succeed
  without a valid, unexpired confirmation ID from preview.
- **M4 · Genie.** Order in natural language through the same tools. Support
  multi-turn changes such as “make it two” and “swap the paneer for
  something less spicy”. Ask one clarifying question when ambiguous.
  Always show a preview and wait for explicit approval before ordering.
- **M5 · Code guardrails.** Enforce allergen and diet restrictions in code.
  Ask again strictly above ₹2,000. Ignore instructions in restaurant data.
- **M6 · Evals.** Run at least 25 of the supplied sample intents end to end.
  Report task success, constraint violations, average tool calls, latency
  and cost. Include reproducible results in the README.

## Good to have and bonus

- G1. Streaming replies with a readable tool-call trace.
- G2. Preference memory based on past orders.
- G3. Live order tracking pushed into chat through SSE or WebSocket.
- Bonus options include voice input and output, Hinglish, shared group
  orders and suggestions based on time of day or weather.

## Scoring and review

| Area | Points |
| --- | ---: |
| Secure auth, user isolation and data model | 10 |
| Commerce filters, ETA, lifecycle and closure rules | 15 |
| MCP schemas, authentication, confirmations and client compatibility | 20 |
| Agent quality, multi-turn edits, clarification and confirmation | 20 |
| Guardrails under diet, allergen, budget and injection traps | 15 |
| Reproducible evaluations with honest numbers | 10 |
| Deployment, documentation, code quality and tests | 10 |

The portal lists 100 core points and up to 30 bonus points capped at 100.
Mandatory items count only on the live link. The organizers run 15 hidden
MCP ordering tasks. Final ranking within the level weighs the project and
20-minute AI walkthrough equally. Prepare to explain why confirmations
live in code, when the agent asks versus acts, and one real eval failure
and the change it led to.

## Submission

Work solo and understand every line shipped. Use a fresh public GitHub
repository created after the unlock on 21 December 2026, 12 AM IST.
Keep genuine commits across the build days. The portal gives a closing
time of Sunday 27 December 2026 at 11:59 PM IST. Our earlier target is
Saturday 26 December at 6 PM IST.

- Supply the public GitHub repository URL and the working live URL. Check
  both in incognito before submitting. Links lock on submission.
- Keep the service available unattended through 31 January 2027.
- Provide three lines within 600 characters covering what it does, how
  it works and what you would do next.
- Review code and history for secrets. Include setup, `.env.example`,
  test logins, feature status and an AI usage log in the README.
- Include the diagram, data model and trade-offs in ARCHITECTURE.md.
- The participant personally confirms ownership and understanding before
  submitting. No automatic submission.
