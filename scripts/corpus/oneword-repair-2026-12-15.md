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
