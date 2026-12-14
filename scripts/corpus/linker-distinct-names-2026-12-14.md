# Parent linker: distinct titles in one call (2026-12-14)

## Defect
- `linkIngestedActs` (lib/legalActParent.ts) runs after every ingest. To resolve an enabling clause's "Zakon o …" to a stored title, `lawNamesForJurisdiction` read `law_name_local` from every `legal_articles` row of the jurisdiction, 1,000 at a time, ordered by id: 166k rows for Serbia, 250k for Slovenia.
- Deep offset pages hit the service_role statement timeout (30 s). It threw on 2026-12-14 after the filename-cap ingest.
- Since the hand-run backfill of 2026-10-03, `legal_act_parent` had gained 0 rows: it held exactly the 5,853 backfill rows.

## Change
- **New function `public.legal_law_names(p_jurisdiction text) RETURNS text[]`:** the distinct titles as one array.
  - It returns one array rather than a set because PostgREST caps set-returning RPCs at max-rows.
  - It is applied via apply_migration "legal_law_names".
  - The migration file's function text is the `pg_get_functiondef` read-back, byte for byte: `cmp` reports identical, 318 bytes, md5 5ef10fdb2bd4c5423529a4019ff6c707.
  - Grants read back from `pg_proc.proacl`: `{postgres=X/postgres,service_role=X/postgres}`.
- **Index used:** the plan is an index-only scan on `legal_articles_full_filter_idx`. Its definition, read from `pg_index` via `pg_get_indexdef`: `CREATE INDEX legal_articles_full_filter_idx ON public.legal_articles USING btree (jurisdiction, law_category, law_name_local)`. No index was added or changed.
- **Code:** `lawNamesForJurisdiction` calls the RPC once and builds the same normalised-key map with the same dedupe and cache, so `matchParentLawName` is unchanged.
- **CI:** the quarterly-sync job has `SUPABASE_SERVICE_ROLE_KEY` but no `DATABASE_URL`, which is why this stays on PostgREST.

## Lookup timing (PostgREST RPC from a local client)

| jurisdiction | rows | names | first call | second call |
|---|---|---|---|---|
| slovenia | 250,192 | 4,043 | 0.97 s | 0.23 s |
| serbia | 166,567 | 5,533 | 0.87 s | — |
| croatia | 22,446 | 748 | 0.15 s | — |

- Name counts equal `count(distinct law_name_local)` per jurisdiction.
- In the database, `EXPLAIN ANALYZE` of the same query on Slovenia ran in 0.97 s. A recursive loose index scan on `unique_article` took 3.6 s and was not used.

## Linker run on the 213 filename-cap acts only
- **Undo file, written before any write:** `scripts/out/legal-act-parent-backup-2026-12-14.json`. It holds all 5,853 rows; SHA-256 of the sorted rows f5116fca95d4aea69c0e0a67fabd9d140032625c73a9267072866a0071703825. Before the run, 0 rows existed under the 213 names.
- **Result:** `linkIngestedActs` completed without throwing in 28.3 s.
  - It wrote 212 rows (all Serbian) for 168 of the 213 acts; 149 rows resolved to a stored parent.
  - The 4 Croatian acts are laws with no enabling clause.
- **Revert trigger held:** all 5,853 backed-up rows are present and identical, the SHA-256 is unchanged, and there are 0 new rows outside the 213.

## What a full pass would do: computed read-only, not run
- **Method:** the first chunk of every act (lowest article, then paragraph, as the linker orders them), run through `parseEnablingParents` and `matchParentLawName`. A pass replaces each processed act's rows: delete by child name, then insert.

| jurisdiction | acts | acts with a clause → rows to write (resolved) | correct gaps: laws, no clause | other gaps: not laws, no clause | skipped: no article 1 |
|---|---|---|---|---|---|
| serbia | 5,533 | 2,374 → 3,109 (2,237) | 359 | 2,779 | 20 (+1 "Untitled 1") |
| croatia | 748 | 7 → 18 (2) | 729 | 12 | 0 |
| slovenia | 4,043 | 61 → 146 (1) | 3,952 | 24 | 6 |
| bih_fbih | 264 | 0 | 221 | 41 | 2 |
| bih_rs | 182 | 0 | 126 | 56 | 0 |
| bih_brcko | 56 | 0 | 49 | 7 | 0 |
| montenegro | 81 | 0 | 76 | 5 | 0 |

- **"Laws"** means the folded title starts with zakon/zakonik/ustav/ustavni or the Cyrillic forms. A law has no enabling clause, so "no row" is correct for it.
- **A full pass would destroy backfill rows.**
  - For 2,423 Serbian acts that have backfill rows today, the first stored chunk has no enabling clause. The pass would delete their 3,305 rows and write nothing back. 3 more acts would change (4 rows to 5). 1 Slovenian row would go.
  - In a sample of 400 of the 2,423, the stored first chunk starts at "Члан 1." with no preamble:
    - 208 have the "на основу" formula only in a later chunk, usually a citation inside the text, not the enabling clause;
    - 189 have it nowhere;
    - 3 have it in the first chunk.
  - The backfill was evidently built from text that still had the preamble. The stored corpus does not.
- **Croatia and Slovenia:** at the current parser, a full pass would add 18 Croatian rows (2 resolved) and 146 Slovenian rows (1 resolved). Almost every gap there is a law, i.e. a correct gap.
- **Correction:** the hazard was not full-pass-only. The linker runs after every ingest, so once it stopped timing out, the next ordinary ingest touching any of the 2,423 acts would have cleared its links. The guard below closes this in this PR.

## Not part of this change
- **The 49 Serbian acts stored under one-word names** (7,090 rows) are queued, not started and not measured.
- For that task's planning: `unique_article` is `CREATE UNIQUE INDEX unique_article ON public.legal_articles USING btree (jurisdiction, law_name_local, article_num, paragraph_num)`, read from `pg_index`.
- Rewriting those rows under new titles must not collide with it, and deleting the old rows needs the same transaction or its own undo file.

## Guard (added in this PR, unconditional)
- **Behaviour:** `linkIngestedActs` parses the act's first chunk **before** touching the table. If it finds no enabling clause, the act's existing rows are left alone: no delete, no insert. Rows are deleted only when parsed parents are about to replace them.
- **Why:** a missing clause is not proof of a missing parent. The clause sits in the preamble, and the preamble is missing from the stored text of most of these acts (below).
- **Unit test:** `lib/legalActParent.names.test.ts`. An act without a clause makes 0 writes; an act with one gets exactly 1 delete then 1 insert.

### Proof on live data (2026-12-14)
The writes were logged by wrapping `supabaseAdmin.from` while still executing them.

| case | acts | clauses parsed | deletes | inserts | rows before → after |
|---|---|---|---|---|---|
| A: no clause in stored text (10 of the 2,423) | 10 | 0 each | 0 | 0 | 13 → 13, byte-identical to the undo file |
| B: clause present (5 of today's 168 linked acts) | 5 | 1, 1, 2, 1, 1 | 5 | 5 | 6 → 6, identical |

- **Revert trigger:** checked before and after. All 5,853 backed-up rows are present and unchanged, the SHA-256 is identical (f5116fca…), and the table total is 6,065 (5,853 + 212).

### Cost
- **Measured:** 213 acts in 28.3 s, i.e. 0.13 s per act with one delete and one insert each, including one names call of about 0.9 s. The 5-act case B run was slower, at 1.98 s per act, because the cold first call and connection setup are spread over only 5 acts.
- **A pass over all 10,907 acts:** with the guard, only acts with a parsed clause write anything: 2,442 acts (Serbia 2,374, Croatia 7, Slovenia 61).
  - At 0.13 to 2 s per act that is about 5 to 80 minutes of writes.
  - On top of that comes reading every act's first chunk, a one-off query of about 476k rows.
- **It is a script job.** Each step is a short request, so no single request nears the 30 s limit, but the whole pass takes minutes and must never run inside a web request.

## Recorded, not acted on: the parent link needs the preamble
- **The link can only ever work for acts whose preamble survived ingest.** The enabling clause ("На основу члана … Закона о …") sits in the preamble, before article 1.
- **The 2,423 Serbian acts** whose stored first chunk has no clause were matched by source-URL uuid → `download-log.json` → the downloaded file in the main checkout:
  - **2,419:** the file on disk has the enabling clause before article 1, so the preamble existed and was dropped at ingest. All were first ingested on 2026-11-04.
  - **4:** the source_url is an ELI link with no viewAct uuid, so they were not matched to a file.
- **This is the existing open preamble defect**, partially fixed in November with some acts deliberately excluded. Only 2 Serbian acts with parent rows have a preamble stored as its own row (empty `article_num`), and the linker skips such rows because `articleOrder("")` sorts them last.
- **Neither the preamble pipeline nor that ordering was changed.** Until the preamble is restored, these acts keep their links only through the hand-run backfill, which the guard now protects.
