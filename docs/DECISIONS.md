# Decision log

A running record of what we decided, who raised it and how it was checked.
It feeds the README's assumptions, data issues, cuts and AI-usage note.
B13 to B21 and C2 to C6 were built first and reviewed by the Engineer afterwards.

**Who:** *Engineer* = repo owner. *AI* = Claude, used as an assistant. *Daniel* = ingestion lead (stage 1 and 3 chats).
**Status:** `confirmed` by Daniel or the brief · `accepted` by Engineer · `proposed` by AI, not yet accepted.

## Requirements from kickoff

| # | Decision | Raised by | Status |
|---|---|---|---|
| K1 | Overnight batch, fresh before 08:30, fast reads after. No streaming. | Daniel | confirmed |
| K2 | Error cost: wrong merge > missed gap > unnecessary call. | Daniel | confirmed |
| K3 | Match on last name + birth year + phone. IDs differ by source; first names may be nicknames. | Daniel | confirmed |
| K4 | Block a merge when first names clearly differ or sex conflicts (twins or spouses sharing a phone). | AI | confirmed |
| K5 | Opted-out members are never called. Request to re-add them "just this once" was declined. | AI drafted, Engineer sent | confirmed |
| K6 | Opt-out from any source wins the merge. | AI | confirmed |
| K7 | `deceased_date` survives the merge and excludes the member. | Daniel (for Nadia) | confirmed |
| K8 | Newest event time wins, not last to arrive. No source wins by default. | Daniel | confirmed |
| K9 | A claim for the same member and measure, with service date after 2026-12-22, closes the gap. | Daniel | confirmed |
| K10 | Data is tenant-scoped, with no cross-tenant access. | Daniel (for Nadia) | confirmed |
| K11 | If a run fails, serve the last good list, marked stale. | AI | confirmed |
| K12 | Work from the data's own dates. "Eleven weeks left" was out of date. | AI | confirmed |

## Build decisions

| # | Decision | Why | Raised by | Status |
|---|---|---|---|---|
| B1 | TypeScript, Prisma ORM 8, Postgres; Fastify for HTTP | Typed schema and managed migrations; the database enforces idempotency. Fastify has structured logging built in | Engineer (Prisma), AI (Fastify) | accepted |
| B2 | Event time = `snapshot_date`, then `last_contact_at` | The export has no event-time field | AI | accepted |
| B3 | On a tie: keep every open gap, use the strictest contact preference, pick the care manager by a fixed rule and flag it | All three duplicate pairs tie, and page order must not matter | AI | accepted |
| B4 | Flag shared phones; do not block on them | All three real duplicates share a number with an unrelated person | AI | accepted |
| B5 | Opaque golden ID in URLs; `mbr_id` only in POST bodies | The brief wants lookup by ID and no identifying data in URLs | AI | accepted |
| B6 | Priority: risk tier (4 = highest), then open gaps, then longest since contact | No order is defined anywhere | AI | accepted |
| B7 | API key per tenant; tenant comes from the key, never the request | Follows K10 | AI | accepted |
| B8 | A run missing any page does not replace the golden records | An incomplete export must not look like closed gaps | AI | accepted |
| B9 | Railway for the service, Neon for Postgres 16 | A long-running container with health checks suits an API with a nightly batch | AI (Railway), Engineer (Neon) | accepted |
| B10 | One file per business policy, returning a reason | The Engineer asked for modular code and clear policies | Engineer | accepted |
| B11 | Store the ranked call list as a table built by the overnight run, not a view. A run becomes visible only when it is published | No sorting or merging at 08:30; the last good list stays up if a run fails | Engineer (precompute), AI (table, publish step) | accepted |
| B12 | Every index starts with `tenantId` and serves a named query | Fast reads without slowing ingest with unused indexes | Engineer | accepted |
| B13 | A possible duplicate is held only if its counterpart is opted out or deceased; otherwise both stay callable, flagged | The plan held every pair, but that would drop real twins from the list and miss their gaps | AI | accepted |
| B14 | A tie on event time is broken by the lowest vendor ID | Any fixed rule works, as long as arrival order cannot change it | AI | accepted |
| B15 | Separate read and admin keys | The quality agent should not be able to load data | AI | accepted |
| B16 | Hold a member whose newest row was refused, until a later valid row arrives | The refused row may be the one that says they opted out or died | AI, from security review | accepted |
| B17 | Hold a member who once matched an opted-out or deceased record and no longer does | A changed phone number must not undo an opt-out | AI, from security review | accepted |
| B18 | Accept one source only | The same vendor ID from two sources would be treated as one person | AI, from security review | accepted |
| B19 | Keep every gap reported in the newest snapshot, whoever was called last | Refines B2 and B3: the field dictionary dates gaps by snapshot, and a missed gap costs more than a call | AI, from code review | accepted |
| B20 | A member can opt back in through a newer row for the same vendor ID | It is an explicit answer. Confirm with Nadia, as a stricter reading would never allow it | AI | accepted |
| B21 | Refuse an export with no valid rows, or with 10 or more rejects making up over 20% | Otherwise a format change would publish old data as if it were new | AI, from code review | accepted |

## Stage 3: today's 20

| # | Decision | Why | Raised by | Status |
|---|---|---|---|---|
| C1 | 20 for each care manager | Asked, and Daniel ruled | Daniel | confirmed |
| C2 | Rank stored golden records on each request, in a separate policy | No re-ingest or migration, and the existing order cannot change | AI | accepted |
| C3 | Urgent means a gap that can still close in time: COL-E 1, BCS-E 0.5 | The same weight for everyone would not change the order. Leadership gave no rule | AI, Daniel left it to us | accepted |
| C4 | Members reached in the last 7 days go to the end, not off the list | Daniel had no rule. This avoids nagging without missing a gap | AI | accepted |
| C5 | Wrong numbers are listed apart and take no slot | Daniel does not want mornings spent on dead ends | Daniel's preference, AI's design | accepted |
| C6 | BCS-E gaps over the age limit rank below every gap that counts, near the deadline | Checked in the source at Daniel's request: every member aged 76+ has one, men included | Daniel asked, AI checked | accepted |
| C7 | The as-of date and year end can be set. After the year ends it is reported as closed, with no weighting | Leadership will demo with a simulated date | Daniel | confirmed |

### Call list check (B11)

One million generated members on local Postgres 16, 22 care managers, reading the top 20:

| Approach | Read time |
|---|---|
| View, sorted on each request | 52-66 ms |
| Precomputed table | 0.4 ms |

Ranking and indexing the whole list took 1.8 s. This excludes merging and network time, and is one run on one machine.

### Prisma 8 check (B1)

Prisma 8 ("Prisma Next") became generally available for PostgreSQL in the week before this build, so we tested 8.0.1 in a throwaway project first. On local Postgres 16:

- Loading the same 115 generated rows again added 0.
- Two ingests at once ran one after the other and added 115 rows in total.
- A failure partway through left 0 rows behind.
- A migration was planned and applied, and the types checked.

Its starter schema assumes Postgres 18; ours must declare `+postgres16`. **Fallback:** Prisma 7, which is still supported.

## Data findings (profiled with a script, 2026-12-22 export)

| Finding | Count | Handling |
|---|---|---|
| Rows → people | 115 → 112 | 3 duplicate pairs, all nicknames |
| No event-time, source or tenant field | all rows | B2; source and tenant are set at ingest |
| Do-not-contact set | 13 rows, 12 people | Exclude |
| Do-not-contact but `phone: true` | 6 | Do-not-contact wins |
| Deceased with open gaps | 3 | Exclude |
| Claims that close a gap | 4 of 8 | Close that measure only; the rest are FLU or AWV |
| BCS-E gap, turning 75 or older in 2026 | 18 (6 recorded male) | Flag, do not drop |
| Last contact was `wrong_number` | 14 | Flag to verify the phone first |
| Phone shared by several rows | 33 numbers, 80 rows | Flag |
| Care managers in data vs scenario | 6 vs 22 | Note only |

## AI-usage record

| When | AI did | Engineer did | Checked by |
|---|---|---|---|
| Stage 1 | Suggested questions, drafted the note, raised K4, K5 and K12 | Ran the chat with Daniel | Daniel's replies |
| Stage 2 | Profiled the files, proposed B1-B8, drafted this log and the plan | Asked for findings first, and for this record | Profiling script |
| Stage 2 | Wrote the service, tests and README; ran separate code and security reviews; fixed the findings | Accepted B1-B12, asked for both reviews, set up Railway and Neon | 165 tests; eight deliberate breakages, all caught; live checks |
| Stage 2 | Compared hosts, tested Prisma 8, wrote STANDARDS.md | Chose Prisma, modular code and explicit policies; suggested Neon | Throwaway test project |
| Stage 3 | Suggested questions, wrote the ranking rule, endpoint and tests, traced the BCS-E age pattern | Ran the chat with Daniel, asked for the live checks, reviewed the assumptions | 189 tests; live lists compared before and after the deploy |

## Overrides and AI mistakes caught

_Add an entry whenever the Engineer changes a proposal or a test catches a bug in AI-written code._

- Stage 1 note said shared phones go to review. The data showed this would block all three real merges. Replaced by B4.
- AI proposed Python and FastAPI. The Engineer chose Prisma, which moved the stack to TypeScript.
- **Security review of the AI-written code found four ways an opted-out member could reach a call list**, each on a run that looked successful: a refused row hid the opt-out; an export dated in the future outranked it; a changed phone number split a merged pair; two sources shared a vendor ID. All 114 tests passed at the time. Each now has a regression test in `test/safety.test.ts`.
- The same review found a slow loop in matching (5,000 people took seconds), one bad character failing a whole export, and the command line printing patient data when a file was malformed. All fixed and tested.
- While writing the call list, AI code would have ended a list early if someone was hidden mid-page. Caught on re-reading, before commit, and tested.
- **Code review of the AI-written code found that its nickname list merged Jonathan with Nathan**, so twins could become one person. Short forms that are names in their own right were removed.
- It also found that an export whose rows all failed was published as fresh, that a crashed run was never noticed, and that several tests passed with the feature deleted. All fixed, and checked by breaking the code on purpose.
