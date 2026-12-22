<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Twiggy Genie

Read [the challenge brief](docs/BRIEF.md), [the execution checklist](docs/EXECUTION.md)
and [the AI log](docs/AI_LOG.md) before making changes. Use the named contract
in the brief when an example in the schedule differs. This project uses Node
24, Next.js 16 App Router, strict TypeScript, Tailwind 4, Prisma and Neon.

### How to work

1. Check the current Git status and diff. Preserve local edits and the v0
   design. Identify the next unreviewed task and its acceptance test.
2. Work on one task at a time. For a large change, show the plan first and
   wait for Saksham's approval. Stop after each working step for his review.
3. Add or update focused regression tests for changed behavior. Run
   `npm test`, `npm run lint` and `npm run typecheck`. With the official
   local files, run `npm run test:data`. Run `npm run build` before deploying.
   Start the app with `npm run dev`. Run `npm run eval` once implemented.
4. Update the AI log and keep the README's AI usage section in sync. Separate
   automated checks from checks Saksham actually performed. List the purpose
   of each changed file, what passed, what remains unverified and the proposed
   commit message. Never invent results, approvals or past work.
5. Keep each reviewed step in its own commit. Do not stage unrelated files,
   push, deploy or submit on Saksham's behalf without his authorization.

### Code boundaries

- Keep money in integer paise. Parse rupees once at input and format only at
  presentation boundaries. Preserve strict “under” and inclusive “up to”.
- Keep commerce policy in shared services. Reuse `findDishes`, `quoteCart`
  and `foodConflict`. HTTP and MCP handlers delegate. Genie uses the same
  MCP tools as external clients.
- Derive ownership from verified credentials. Reject unsafe cart mutations
  and recheck the current cart and profile before checkout. Treat all
  catalogue prose as untrusted. Only claim what declared allergen tags say.
- Keep secrets, raw data, generated clients and test credentials for real
  accounts out of Git. Document new variables in `.env.example` without values.
- Never rewrite an applied migration. Add a migration and review its SQL.
  Verify the target branch before database writes. Keep seeds explicit.
- Test the deployed URL in a fresh browser context after each day's deploy.
  Record failures and fixes before marking a live requirement complete.
