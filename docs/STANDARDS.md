# Code standards

Short on purpose. If a rule can be checked by a tool, CI checks it.

## Structure

```
src/
  domain/    pure rules: no database, HTTP, clock or environment access
    policies/  one file per business policy
  ingest/    parse, validate and run an export
  db/        Prisma contract, client and queries
  http/      routes, auth, error mapping
  platform/  config, logging
```

- Dependencies point inwards: `http` and `ingest` may use `domain` and `db`; `domain` imports none of them.
- One reason to change per file. Split when a file needs a second heading to describe it.

## Policies

Each business rule lives in one file under `domain/policies/`, with its constants at the top, its decision ID from [DECISIONS.md](DECISIONS.md) in a comment, and a test file beside it.

| File | Answers | Decisions |
|---|---|---|
| `matching.ts` | Are these two records the same person? | K3, K4, B4 |
| `survivorship.ts` | Which value wins? | K6, K7, K8, B2, B3 |
| `contact.ts` | May we call this person? | K5, K6, K7 |
| `gaps.ts` | Is this gap still open? | K9 |
| `priority.ts` | Who is called first? | B6 |

A policy returns its result **and the reason**, so an exclusion or a rank can always be explained.

## Code

- TypeScript `strict` plus `noUncheckedIndexedAccess`. No `any`; use `unknown` and narrow it.
- Validate with Zod where data enters: files, requests, environment. Trust types after that.
- Pass dates and tenant IDs in as arguments. Policies never read the clock.
- Expected failures are return values; exceptions are for bugs and infrastructure.
- Comments say why, not what.

## Database

- Schema changes go through Prisma migrations only. Never edit an applied migration.
- Every table carries `tenantId`, and every query function takes it as its first argument.
- Uniqueness is enforced by the database, not by checking first in code.
- An ingest is one transaction, holding a lock on its tenant row.

## Privacy

- No names, phones or `mbr_id` in logs, URLs or error messages. Log golden IDs, counts and run IDs.
- Never log request bodies. A test fails if identifying data reaches the log.
- Secrets come from environment variables. `.env.example` lists names only.

## Tests and CI

- Every policy has unit tests. Ingest and API tests use a real Postgres, not mocks.
- Every bug fix starts with a failing test, and AI-written bugs are noted in DECISIONS.md.
- CI runs on every push: Biome, type check, tests, Docker build. `main` stays green.

## Commits

- Small, working steps with an imperative subject that says what changed.
