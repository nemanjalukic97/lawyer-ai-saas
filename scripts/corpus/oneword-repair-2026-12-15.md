# One-word acts repair: criteria and revert triggers (2026-12-15)

Written and committed before any measurement or write.

## The defect
- 49 Serbian acts are stored in `legal_articles` under 23 one-word or filename-like titles: 7,090 rows. The titles are:
  - ЗАКОН, Zakon, zakon, ПРАВИЛНИК, ОДЛУКА, УРЕДБУ, Уредба, ЗАКЉУЧАК, ПРОГРАМ, УПУТСТВО, УСТАВНИ ЗАКОН, СТРАТЕГИЈУ, СТАТУТ, ПРАВИЛА, РЕШЕЊЕ, НАРЕДБА, СПИСАК;
  - 017-2006, 088-2010-zakonodavni, 09-2002-9-Pravilnik, 12-2002-2-Pravilnik, 24-1993, 87-1993.
- The article id hashes `jurisdiction|law_name_local|article_num|paragraph_num`. Acts that share a title therefore overwrote each other: 3,997 rows are measured lost, 3,160 of them proven collisions.
- Measurement: `oneword-acts-measured-2026-12-14.md`.

## Decision (Nemanja)
- **27 acts are re-downloaded and re-ingested under their true titles.** The list, with uuids, is in `oneword-repair-targets-2026-12-15.json`.
- **22 acts are deleted without replacement:**
  - the international auditing standards translation;
  - the МСФИ translation;
  - the Combined Nomenclature commentary;
  - ИПАРД 2014–2020 and ИПАРД III 2021–2027;
  - the civil-service training programme Правилник;
  - the Health Care Development Plan Одлука;
  - the Water Management Plan Уредба;
  - the Spatial Plan 2010–2020 Закон;
  - the Education Strategy 2030;
  - the sludge programme;
  - the trafficking action plan 2019–2020;
  - the eco-design standards list;
  - the youth strategy 2015–2025 (gone from the catalog);
  - the local self-government reform programme (gone from the catalog);
  - Закон о буџету за 2025;
  - Одлука о замени пољопривредног земљишта;
  - Уредба Комисије (ЕЗ) 1439/2007;
  - the two Одлуке establishing bodies of named people (the Southwest Serbia working group and the anti-discrimination council);
  - Решење РИК о додели мандата (gone from the catalog);
  - Одлука бр. 3/2025 Транспортне заједнице.
- **The five keep acts that may no longer be in force stay in.** They are the starting list for the temporal-validity work:
  - Закон о поверавању јавних овлашћења Ауто-мото савезу Југославије (СРЈ);
  - Закон о поверавању јавних овлашћења Југословенском црвеном крсту (СРЈ);
  - Наредба о предузимању мера за спречавање уношења заразне болести слинавке и шап (2011);
  - Правила за примену Одлуке… Високог савета судства (the 2009–10 review procedure);
  - Уредба о начину израде и доношењу техничких прописа и регистру тих прописа (СЦГ).

## Order (the safety design)
1. Criteria committed.
2. Dump.
3. Download all 27.
4. Only then delete.
5. Ingest.
6. Verify.

**If any of the 27 fails to download, nothing is deleted at all.** We stop and report instead.

## Undo
- `legal_articles` has no soft-delete mechanism: no deleted/active column, no trigger, no rule, no archive or history table. **The dump is the only undo.**
- The dump holds all 7,090 rows with every column, including the embedding, plus the 11 `legal_act_parent` rows. It goes under `scripts/out/` with its SHA-256 recorded.
- Before any write, the restore is rehearsed inside a transaction that is rolled back.

## How the rows are cut
- Today's rows came from the Serbian article cutter: `runLaw(title, chunks, runOptionsFor("serbia", true))` in `_tmp-a26-run.ts`, run over the 2,000-character chunks from `fileToArticles`.
- The repair uses the same two steps on the fresh files.
- Acts the cutter rejects as `no-heading` keep their chunk rows: the bird-habitat Одлука, the Наредба, and the gas-transport methodology.

## Acceptance
- **All 27** are present under their true titles, read back from the database. `law_name_local` equals the file's `Naziv:` byte for byte.
- **Zero rows** remain under any of the 23 one-word titles.
- **Headings:** for each of the 27, every article heading in its fresh file is present under the true title, except headings the database also lacks today (see "Cutter defect" below).
- **Not a criterion: the row count.** The 27 hold 3,400 rows today. The mining Правилник alone holds 2,367 rows for 354 articles. The cutter decides the final count. Before and after counts are reported, and a difference is not a failure.

## Revert triggers (decided now; the third as corrected by Nemanja)
- **Any row outside the 7,090 is deleted:** revert everything.
- **Any `legal_act_parent` row outside the 11 changes:** revert everything.
- **An act comes back with fewer articles than the database holds for it today:** revert that act and report.
  - The comparison is against the current database, not the file.
  - **Heading acts:** every article key stored today must be present after. The one range key, `119-122` in Закон о планирању и изградњи, counts if the same key or each of 119 to 122 is present.
  - **Chunk acts:** every row's text stored today, whitespace-normalised, must appear in the act's new joined text.
  - A heading missing both today and after is not a regression.
- The same comparison is run on the fresh files before the delete. A predicted regression stops the task before anything is deleted.

## Cutter defect: recorded for its own task, not this task's failure
On the 2026-12-14 files, the article cutter folds these headings into the previous article. Today's database lacks the same articles.

| Act | Article | What precedes the heading |
|---|---|---|
| Упутство о јединственим стандардима за изборни материјал (пречишћен текст) | чл. 6 | rubric line "Боја гласачких листића и контролног листа за проверу исправности гласачке кутије" |
| same act | чл. 17 | rubric line "Спреј за обележавање прста бирача" |
| Упутство о начину подношења и поступања у Републичкој изборној комисији по приговорима… (пречишћен текст) | чл. 9 | rubric line "Приговор физичког или правног лица чије је име садржано у називу изборне листе или у називу подносиоца изборне листе" |
| Правилник о условима које морају испуњавати правна лица регистрована за извођење посебне обуке… заштите од пожара | чл. 9 | gazette note "*Службени гласник РС, број 86/2011" |
| Уредба о начину израде и доношењу техничких прописа и регистру тих прописа | чл. 4 | neither: the heading follows directly on the last sentence of чл. 3 ("…као и научна достигнућа, знања и пракса.") |
| Закон о планирању и изградњи (lettered) | чл. 166д | gazette note "*Службени гласник РС, број 62/2023" |

- These are rechecked on the fresh files, and the results section says whether they changed.
- **The 17 lettered articles** missing from Закон о планирању и изградњи are reported as a number, not a criterion. The dry run on the old file brings back 16.

## References that will dangle (recorded, not rewritten)
- 12 `legal_search_logs` rows, 9 `rag_query_logs` rows and 4 usage records hold ids of these rows.
- The new ids hash the true title, so all 25 dangle under either outcome.

## Recorded, not done
- **`legal_keyword_token_df` (serbia) goes stale with this change.** The IDF path is gated (`KEYWORD_IDF_WEIGHTED_PATH = false`), so ranking is unaffected. Invalidating it is left to Nemanja.

## Results (2026-12-15)

### Order kept
- **Download:** 27 updated, 0 new, 0 unchanged, 0 failed.
  - Only the 27 target files changed under `downloads/serbia-laws` (11,046-file snapshot); none were added or removed.
- **Title check:** 26 `Naziv:` lines equal the catalog title.
  - The exception is Упутство о јединственим стандардима за изборни материјал, whose file reads "УПУТСТВО о јединственим стандардима за изборни материјал (пречишћен текст)". That is the same title with the act type in capitals.
  - It is judged a case form, not a bare word, and stored exactly as its `Naziv:`.
- **Pre-delete regression gate on the fresh files:** 0 predicted regressions in 27 acts.
- **Restore rehearsal before the write:** passed. The md5 over every column of all 7,090 rows was unchanged after a delete and re-insert, then rolled back.
- **The write rehearsal ran in full, then was rolled back. The real write was one transaction with the same checks:**
  - deleted ids = the 7,090 dumped ids;
  - the parent rows deleted = the 11 dumped rows;
  - the md5 of every other parent row is unchanged.

### Numbers, kept separate
| | Acts | Rows |
|---|---|---|
| Deleted outright | 22 | 3,690 |
| Removed and replaced | 27 | 3,400 |
| Written under the true titles | 27 | 1,778 |
| `legal_articles` serbia | | 166,567 → 161,255 |
| `legal_articles` all | | 511,601 → 506,289 |
| `legal_act_parent` | | 6,065 → 6,054 (−11), then +20 by the linker = 6,074 |

- **Row count is not a criterion.** Most of the drop is in the mining Правилник: its 2,367 rows held other acts' text written over it by the collisions. It now holds its own 354 articles.
- **Lost keep-list rows back: 309 of 314.**
  - Including the bird-habitat Одлука: 314 of 319.
  - The 5 not back are exactly the cutter-defect headings below.
- **Lettered articles in Закон о планирању и изградњи:** the measurement lists 18 lettered keys. That is the 17 Cyrillic ones plus `20a`, written with a Latin "a" in the file. **17 are present; 166д is not.**

### Acceptance, read back from the database
- **Names:** all 27 `law_name_local` equal their file's `Naziv:` byte for byte.
- **Old titles:** 0 rows under any of the 23 one-word titles, in serbia and in every jurisdiction.
  - 0 `legal_act_parent` rows name one as a child or as a parent.
- **Headings:** every heading in each fresh file is present under the true title, except the 5 cutter-defect headings.
- **Revert trigger (as corrected):** did not fire for any act. Every article key stored on 2026-12-14 is present, `119-122` included. Every chunk-act text stored today is contained in the new text.

### Cutter defect, rechecked on the fresh files
- 5 headings, not 6. **Упутство изборни материјал чл. 6 now comes back:** the fresh file cuts it.
- The other five are unchanged. Each is preceded by the same line as recorded above:
  - чл. 17, Упутство изборни материјал (rubric);
  - чл. 9, Упутство РИК приговори (rubric);
  - чл. 9, Правилник обука заштита од пожара (gazette note 86/2011);
  - чл. 4, Уредба технички прописи (neither);
  - чл. 166д, Закон о планирању и изградњи (gazette note 62/2023).

### Deviations from the plan
- **Columns come from the ingest and the cutter, not from the dump.** The dump's `law_name` is the one-word title, and its `amending_act` carries collision text from other acts.
  - `law_name`, `law_category`, `effective_date`, `source_url`: from `fileToArticles` on the true title.
  - `amending_act`: from `runLaw`.
  - Exact-duplicate parts are dropped (2 rows), and multi-part articles are numbered as in the November build (`buildInsert`).
  - `is_excerpt`: empty article number or after the commencement article; true for the three chunk acts, as stored today. 148 rows.
- **110 rows have an id the standard key cannot give.** Two acts carry the amending laws' own provisions ("одредбе које нису унете у пречишћен текст"), whose article numbers repeat the main law's with paragraph NULL. That happens in 52 keys across 4 acts. Today's database holds 261 such rows.
  - These rows get a deterministic id: sha256 of the stable key + `amending_act` + position within the key.
  - `unique_article` allows them, as it does today, because the paragraph is NULL.
- **Three rows of the enzyme Правилник (чл. 20 §1, §9, §48) exceed the embedding model's 8,192-token limit,** because `embed()` sends both text columns. They were embedded from the first 8,000 tokens.
- **The linker added 20 parent rows for 17 acts.** It did not restore the yeast Правилник's row (Закон о стандардизацији), because its first stored article is not numbered 1, so the linker skips it.
  - 9 acts parse no enabling clause: the five laws, the two Упутства and the two Уставни закони.

### Files (main checkout `scripts/out/`, new names only, nothing overwritten)
- `oneword-repair-dump-v2-2026-12-15.jsonl`, sha256 `8246f603b2fd7b33a4a16c770f57b653dadb3f0a81f947ce135098559490c6e2`: **the undo file.**
  - 7,090 rows, every column, embeddings included; timestamps exact.
  - **There is no soft delete. This file is the only undo.**
  - v1 (`…dump-2026-12-15.jsonl`) stored `created_at` shifted to local time and rounded to the millisecond. It is kept, not used.
- `oneword-repair-parent-dump-v2-2026-12-15.json`, sha256 `bed7e402fdf36df1bfa013ffdb1cbfa2a8638054bd08ad3762b600b76ee7101c`: the 11 parent rows.
- `oneword-repair-insert-v2-2026-12-15.jsonl`, sha256 `ce2bd92962ca65acf81e1210b2a35e4d544658707ed6e3627e18be5c31108382`: the 1,778 rows written, with vectors.
  - `oneword-repair-insert-2026-12-15.jsonl` is the partial first embedding run (53 rows). Those vectors were reused, not paid for twice.
- `oneword-repair-insert-ids-2026-12-15.json`, sha256 `24b1f145275ba5a3896e88244e151532fbc37d57ac540b602b8ee8e5061a7e47`: the new ids, for a revert.
- `oneword-repair-old-files-2026-12-15/`: the 27 files as they were before the download, plus `download-log.json` and a manifest.

### Spend
- 1,332,036 tokens counted before spending: **$0.027** at text-embedding-3-small.
