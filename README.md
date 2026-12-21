# Twiggy Genie

A food ordering project for a web chat and external MCP clients. The first
working part checks whether a proposed cart fits a user's food restrictions,
budget and delivery window.

## Try the local example

Use Node.js 24 or newer. Run these commands from the repository root.
No dependencies, API keys or database are needed for this version.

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

## Implementation status

- Working locally — diet and allergen checks, single-restaurant cart quotes,
  budget and ETA checks, and the number of confirmations required.
- Next — import the official catalogue and verify its labels, connect user
  profiles, and store carts and orders in Postgres.
- Pending — HTTP API, test tokens, MCP tools, chat, confirmation enforcement,
  tracking, deployment and evaluation against the supplied intents.

The unit tests exercise individual rules. No end-to-end scores or live test
accounts are available yet. See [the design](ARCHITECTURE.md) for assumptions.
Keep local credentials in `.env` and raw data under `data/raw/`.

## AI usage log

- 21 Dec 2026 — Codex helped plan the implementation, wrote the first TypeScript
  rules, example, documentation and unit tests, and ran the local checks.
