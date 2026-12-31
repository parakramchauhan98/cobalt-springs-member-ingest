# Ingest-and-merge service: build plan

**Goal:** a deployed service that ingests the exports idempotently, merges golden records and serves them by API.

**Architecture:** immutable raw records → deterministic merge → stored golden records → read API. Each ingest is one transaction per tenant, so readers see the last good result until a run commits. Pure functions hold the merge, gap and priority rules.

**Stack:** Node 22, TypeScript, Fastify, Prisma ORM 8, Postgres 16, Zod, Vitest, Biome, Docker.

**Rules behind each task:** [DECISIONS.md](DECISIONS.md) · **How we write code:** [STANDARDS.md](STANDARDS.md)

## Constraints from the brief

- Re-ingesting the same files must not double-count anything.
- Tenant data stays separate in the data model.
- Structured logs; no member-identifying data in logs or URLs.
- Tests on merge, idempotency and priority logic.
- Public repo pushed in small steps, with a Dockerfile.
- README scaling note ≤300 words, AI-usage note ≤150 words.

## Database

| Table | Holds | Key point |
|---|---|---|
| `tenants` | name, `published_run_id` | every other table carries the tenant |
| `api_keys` | hash and role of each key | the key decides the tenant |
| `ingest_runs` | status, counts, timings | feeds the admin view |
| `raw_records` | untouched payloads | unique on tenant, source, kind, record key, snapshot date, content hash |
| `rejects` | bad records with a reason | unique per snapshot and payload, so replays do not add more; also used to hold the member |
| `golden_members` | one row per person, open gaps, flags, exclusion reason | primary key `(tenant_id, golden_id)` |
| `member_links` | `mbr_id` → golden ID | keeps golden IDs stable across runs |
| `call_list_entries` | the ranked list per care manager, with reasons | primary key `(tenant_id, run_id, care_manager, rank)`; readers use the tenant's `published_run_id` |
| `merge_reviews` | pairs that match but conflict | never merged automatically |

### Indexes

| Query | Index |
|---|---|
| Re-ingest check | unique `raw_records (tenant, source, kind, record key, snapshot date, hash)` |
| Care manager's list, by page | primary key of `call_list_entries` |
| Member by golden ID | primary key of `golden_members` |
| Member by `mbr_id`, and claim to member | primary key `member_links (tenant, mbr_id)` |
| All IDs for one person | `member_links (tenant, golden_id)` |
| Search by care manager | `golden_members (tenant, care_manager, golden_id)` |
| Search by last name | `golden_members (tenant, last_name_normalised)` |
| Last run in the admin view | `ingest_runs (tenant, started_at)` |

## Cleanup rules

- **Reject:** missing `mbr_id`, name or birth year, unknown measure code, unparseable date.
- **Normalise for matching only:** lower-case names, strip accents and punctuation; phone to its last 10 digits. Stored values stay as received.
- **Flag, keep:** shared phone, wrong number, BCS-E age or sex mismatch, conflicting care manager.
- **Exclude from call lists:** opted out, deceased, no open gaps, or a possible duplicate of someone opted out or deceased (B13).

## Tasks

- [x] **1. Foundation.** `src/platform/`, `src/db/contract.prisma` with its first migration, `src/http/server.ts`, `Dockerfile`, CI workflow. `/healthz` needs no database; `/readyz` returns 503 without one. **Done when the deployed URL answers both.**
- [x] **2. Ingest.** `src/ingest/`, `data/`. Tests: same files twice adds 0 rows; shuffled pages give the same result; a bad record is rejected and the rest load; a missing page fails the run and keeps the old data.
- [x] **3. Merge.** `src/domain/golden.ts`, `policies/matching.ts`, `policies/survivorship.ts`. Tests: 115 rows → 112 people; Lola = Dolores; conflicting first names or sex go to review; opt-out and deceased survive a newer record without them; input order never changes the output.
- [x] **4. Gaps and priority.** `policies/gaps.ts`, `policies/contact.ts`, `policies/priority.ts`. Tests: 4 claims close gaps; FLU and AWV do not; a service date of 2026-12-22 does not; a claim under a linked ID does; excluded members never appear; ties sort the same way each time.
- [x] **5. API.** `src/http/routes/`, `src/http/auth.ts`. Lookup, search, care-manager list, admin view. Tests: another tenant's key gets 404; no key gets 401; logs contain no name, phone or `mbr_id`.
- [x] **6. README and final checks** on the deployed URL.
- [x] **Stretch.** `/metrics` and an example Kubernetes manifest. Rejected rows are stored with a reason; replaying them is not built.
- [x] **Stage 3: today's 20.** `policies/today.ts`, `src/http/routes/today.ts`. Tests: the weight starts under 30 days; the existing list does not change; wrong numbers take no slot; a closed year has no weighting.

## Easy to miss

- Two ingests at once: take a per-tenant lock so they run one after the other.
- `Engström K.` must work in the care-manager filter.
- A claim for an unknown member is kept and counted, not dropped.
- An opt-out recorded after the list is built must still hide the member, so reads re-check exclusion.
- A newer record with an empty `deceased_date` must not erase an older date.
- Unknown care manager returns an empty list, not an error.
