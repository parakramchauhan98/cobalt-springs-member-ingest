# Decision log

A running record of what we decided, who raised it and how it was checked.
It feeds the README's assumptions, data issues, cuts and AI-usage note.

**Who:** *Engineer* = repo owner. *AI* = Claude, used as an assistant. *Daniel* = ingestion lead (stage 1 chat).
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
| B1 | FastAPI + Postgres | Constraints and transactions give idempotency | AI | proposed |
| B2 | Event time = `snapshot_date`, then `last_contact_at` | The export has no event-time field | AI | proposed |
| B3 | On a tie: keep every open gap, use the strictest contact preference, pick the care manager by a fixed rule and flag it | All three duplicate pairs tie, and page order must not matter | AI | proposed |
| B4 | Flag shared phones; do not block on them | All three real duplicates share a number with an unrelated person | AI | proposed |
| B5 | Opaque golden ID in URLs; `mbr_id` only in POST bodies | The brief wants lookup by ID and no identifying data in URLs | AI | proposed |
| B6 | Priority: risk tier (4 = highest), then open gaps, then longest since contact | No order is defined anywhere | AI | proposed |
| B7 | API key per tenant; tenant comes from the key, never the request | Follows K10 | AI | proposed |
| B8 | A run missing any page does not replace the golden records | An incomplete export must not look like closed gaps | AI | proposed |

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

## Overrides and AI mistakes caught

_Add an entry whenever the Engineer changes a proposal or a test catches a bug in AI-written code._

- Stage 1 note said shared phones go to review. The data showed this would block all three real merges. Replaced by B4.
