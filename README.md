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

## Search the v1 catalogue

Extract the organizer's Twiggy Genie v1 ZIP into `data/raw/` if it is missing.
Check that `data/raw/twiggy_genie_v1/` contains `restaurants.json`, `dishes.json`
and `intents.json`. Git ignores these files.

```sh
npm run test:data
npm run demo:data
```

The demo translates sample request 1 into filters by hand. At the example
Bengaluru coordinates, four dishes satisfy all filters. The fastest is D2114
at R085 for ₹272 in 20 minutes. This is a catalogue search. It does not run
an AI agent, change a cart or place an order.

## Implementation status

- Working locally — diet and allergen checks, single-restaurant cart quotes,
  budget and ETA checks, the number of confirmations required, and in-memory
  search over all 120 restaurants and 3,000 dishes.
- Next — persist the validated catalogue, profiles, carts and orders in Postgres.
- Pending — HTTP API, test tokens, MCP tools, chat, confirmation enforcement,
  tracking, deployment and evaluation against the supplied intents.

The unit tests exercise individual rules. No end-to-end scores or live test
accounts are available yet. See [the design](ARCHITECTURE.md) for assumptions.
Keep local credentials in `.env` and raw data under `data/raw/`.

## AI usage log

- 21 Dec 2026 — Codex helped plan the implementation, wrote the first TypeScript
  rules, example, documentation and unit tests, and ran the local checks.
- 21 Dec 2026 — Codex inspected the supplied v1 data, added the loader and
  distance-based search, and ran the catalogue checks.
