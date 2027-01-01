# Cobalt Springs member ingest

Loads paged member exports and a claims file, merges duplicate records into one golden record per person, and serves each care manager a ranked call list.

**Live URL:** https://cobalt-springs-member-ingest-production.up.railway.app (the home page and `/readyz` are open; routes with member data need a key)

From the supplied files: **115 rows → 112 people → 94 callable** (12 opted out, 3 deceased, 3 with every gap closed by a claim).

```
files → check pages → raw records → merge → policies → ranked lists → publish → API
        (refuse gaps)  (immutable)                      (one transaction)
```

## Run it

You need Node 22.24 or later and Postgres 16.

```bash
cp .env.example .env    # set DATABASE_URL and two keys from: openssl rand -hex 32
npm ci
npm run release         # migrate, create the tenant and keys, load data/orchard
npm start
```

`npm run release` is safe to repeat. Tests need an empty database, set with `TEST_DATABASE_URL`:

```bash
npm run check           # lint, types, tests
```

With Docker, run `docker build -t member-ingest .`, then start it with the same variables. `railway.json` runs the release step before each deployment and waits for `/readyz`.

## API

Send `Authorization: Bearer <key>`. The key decides the tenant. Admin routes need the admin key.

| Route | Purpose |
|---|---|
| `GET /v1/care-managers` | Care managers and how many members each can call |
| `GET /v1/care-managers/{key or name}/priority-list?limit=20&afterRank=0` | The ranked call list, with reasons and freshness |
| `GET /v1/care-managers/{key or name}/today?asOf=2026-12-28` | Today's 20 for that care manager. `asOf` simulates a date and defaults to today in Virginia |
| `GET /v1/members?careManager=ito-m&callable=true` | Search |
| `POST /v1/members/search` `{"careManager", "lastName", "callable", "limit", "cursor"}` | Search that includes a name |
| `POST /v1/members/lookup` `{"mbrId"}` | Look up by vendor ID |
| `GET /v1/members/{goldenId}` | Look up by golden ID |
| `POST /v1/admin/ingest-runs` `{"memberPages", "claims"}` | Load an export. Send `{"bundled": true}` to reload the supplied files |
| `GET /v1/admin/status`, `GET /v1/admin/merge-reviews` | Runs, counts, rejects, possible duplicates |
| `GET /admin` | Status page. In a browser, enter the admin key as the password |
| `GET /metrics` | Request and ingest metrics for Prometheus. Needs the admin key |
| `GET /` | Public page listing the routes. Holds no member data |
| `GET /healthz`, `GET /readyz` | Process is up; database is ready. No key needed |

Vendor IDs and names are accepted only in request bodies, because URLs end up in logs and browser history.

## How it decides

Each rule is one file in [`src/domain/policies`](src/domain/policies), with its tests beside it.

- **Same person:** same last name, birth year and phone, and first names that match or are known nicknames, and no conflict in sex. Otherwise the records stay apart and go to review.
- **Which value wins:** the newest event time, never the last to arrive. Every gap in the newest snapshot is kept, and a blank never replaces a known value.
- **Who may be called:** nobody who is deceased or opted out in any record. There is no override. Anyone whose status is uncertain is held for review, such as when their latest row was refused.
- **Open gaps:** a claim for the same person and measure closes a gap if its service date is after the snapshot.
- **Order:** risk tier, then number of open gaps, then longest since contact.

## Today's 20

[`today.ts`](src/domain/policies/today.ts) ranks the stored golden records on each request, so it needed no new ingest and no migration. `priority-list` keeps its own order.

- **Under 30 days left:** `score = risk tier + weight x closable gaps`. The weight grows from 0 at 30 days to 2 on the last day. A COL-E gap counts as 1 because a kit can be used at home, and BCS-E as 0.5 because it needs an appointment.
- **30 days or more, or after the year has closed:** the usual order.
- **Wrong numbers** are listed under `verifyPhoneFirst` and take no slot.
- **Reached in the last 7 days:** moved to the end, not removed.

`DEADLINE_WEIGHTING=off` returns to the usual order without a new release. `MEASURE_YEAR_END` changes the deadline.

## Assumptions

| Proceeded with | Because | Would confirm with |
|---|---|---|
| Event time is the snapshot date, then the last contact time | The export has no event-time field | Daniel |
| Urgent means the gap can still be closed in time, by the values above | Leadership didn't define it | Leadership, through Daniel |
| BCS-E gaps over age 74 rank last near the deadline | The vendor's rule looks wrong, see below | Orchard |
| Risk tier 4 is the highest | The field dictionary doesn't say | Daniel |
| A missing phone is never matched on; a shared one is flagged | Nobody knows how common they are | Daniel |
| Someone missing from a newer export stays on the list, flagged | A missed gap costs more than an extra call | Daniel |
| A record can opt back in only by saying so in a newer export | It is an explicit answer, not missing data | Nadia |
| If a possible duplicate is opted out or deceased, both are held | We might be calling the person who opted out | Nadia |
| A record that once matched an opted-out one is held if they later separate | We can't tell whose opt-out it was | Nadia |
| An export is refused when all its rows fail, or over 20% (10 or more) | The vendor's format has probably changed | Daniel |
| A snapshot older than 14 days makes the list stale | The vendor's export schedule is unknown | Daniel |
| The vendor's gap status is right, apart from newer claims | It knows screening history that we don't | Daniel |

## Data issues found

| Issue | Count | Handling |
|---|---|---|
| Same person under two IDs, with nicknames (one is Lola for Dolores) | 3 pairs | Merged |
| Merged records that disagree on care manager | 2 pairs | Lowest ID wins, flagged |
| No event-time, source or tenant field | all rows | See assumptions; source and tenant are set at ingest |
| Do-not-contact, but `phone: true` | 6 rows | Do-not-contact wins |
| Deceased, with open gaps | 3 | Excluded |
| Phone shared by several rows | 33 numbers | Flagged, not used alone to match |
| Last call reached a wrong number | 14 rows | Flagged to check the number first |
| BCS-E gap for someone turning 75 or older this year | 18, 6 recorded as male | Flagged, not dropped. All 18 members aged 76 or over have one, men included, while COL-E stops at 75, so the vendor's BCS-E rule seems to have no upper age limit |
| Claims that aren't for either measure | 4 of 8 | Stored, close nothing |
| 6 care managers, where the scenario says 22 | - | Noted |

## What I cut

- **More than one source.** Vendor IDs are only unique within a source, so only `orchard` is accepted. A second source needs the source added to the record and link keys.
- **A nightly scheduler.** Each deployment loads the bundled files. In production, a scheduled job would run `npm run ingest` with fresh ones. Until then, the list is marked stale 26 hours after the last run, or when its snapshot is over 14 days old.
- **Fetching from the vendor API.** The brief supplies files. Paging checks are already in place for a fetcher.
- **A screen for resolving merge reviews.** They are listed, not actioned.
- **User accounts, rate limits and a stored access audit.** There is one key per role, and requests are logged by tenant and role, not by which member was read.
- **Row-level security in Postgres.** Tenant filtering is in the code and tested. A real deployment should also enforce it in the database, with a separate runtime role.

## Scaling to 5M records per tenant

Today one transaction rebuilds a tenant from its raw records in memory. Locally, 26,000 members took 6 seconds and 600 MB, and each stored night adds to that. It suits this customer, but not 5M.

**Queue.** The fetcher writes each page to object storage and queues a message holding its location, never PHI. Workers validate pages and write raw records. The existing unique key makes repeated delivery harmless, so at-least-once delivery is enough.

**Incremental merge.** Store the match key and index it. Each new record marks its key as changed, and workers rebuild only those people. Messages are partitioned by tenant and match key, so one person is never merged by two workers.

**Backpressure.** The queue is bounded. When its depth or the database's write latency passes a limit, the fetcher slows down, which also respects the vendor's 5 requests per second. Each tenant has a concurrency cap, so one large load cannot starve the others. A message that keeps failing goes to a dead-letter queue and raises an alert.

**Publishing.** Lists are already stored per run. Workers build the new run in batches, check its counts, then move one pointer. Readers never see a partial list, and there is no work left at 08:30.

**Storage.** Partition raw records by tenant and month, archive old partitions, and add a read replica.

**What Postgres gives up.** Writes go to a single primary, so ingest eventually meets a ceiling that a distributed store would not have. Large rebuilds leave dead rows for vacuum to clean. Fuzzy name search and analytics over history would also suit other systems better. In return we keep transactions and unique constraints, which is what makes merging safe. I would move only when measurements showed the primary was the limit.

## How AI was used

I used Claude as a pair programmer. It suggested kickoff questions, profiled the files, and wrote most of the code, tests and documents. I ran the conversation with Daniel and made the main choices: Prisma and TypeScript over its Python proposal, one file per policy, precomputed lists with proper indexes, and Railway with Neon.

I didn't rely on its tests alone. I asked for separate AI code and security reviews. They found real bugs that 114 passing tests had missed, including four ways an opted-out member could reach a call list, and a nickname rule that would have merged twins. Each fix has a regression test, and breaking eight safety rules on purpose made the tests fail every time.

The [decision log](docs/DECISIONS.md) shows who proposed what.

More detail: [decisions](docs/DECISIONS.md) · [plan](docs/PLAN.md) · [standards](docs/STANDARDS.md)
