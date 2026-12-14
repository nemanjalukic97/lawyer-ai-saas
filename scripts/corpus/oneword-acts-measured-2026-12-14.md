# The 49 Serbian acts stored under one-word titles: measured, not repaired (2026-12-14)

**Read-only.** Nothing was written, deleted or re-downloaded for these acts.

## Data files (main checkout, `scripts/out/`, not committed)
- `oneword-acts-measure-2026-12-14.json`: per act, the basis, expected, kept and lost counts, with the lost split into same-title and absent.
- `oneword-acts-measure-keys-2026-12-14.json`: per act, the article keys from the file and from the database, the sibling keys and the row ids.
- `serbia-catalog-listing-2026-12-14.json`: the full Serbian catalog listing, 235 areas and 11,538 acts. Listing pages only; no act page was fetched.
- `oneword-acts-delete-candidates-2026-12-14.json`: the 7,090 rows a repair would delete, with ids, sorted-id SHA-256 `1602c375…`.

## Loss (measured)
- **Method:** each act's article keys come from its June file and are compared with the rows stored for that act's source URL. The basis is whatever numbering the stored rows follow: `Члан N` headings, or the ingest's own chunk numbers for files without headings.
- **Overall:** 29 of the 49 acts lost something. Of 7,606 articles expected, 3,609 are kept.

**Collision losses, measured: 3,160.** The article number is stored under the same one-word title, but the row belongs to a sibling act, which wrote last because the id is a hash of the title, article and paragraph.

| Group | Acts | Lost to a sibling |
|---|---|---|
| Zakon | 7 | 2,789 |
| ПРОГРАМ | 2 | 110 |
| ОДЛУКА | 7 | 93 |
| ПРАВИЛНИК | 6 | 64 |
| ЗАКОН | 4 | 55 |
| УРЕДБУ | 3 | 21 |
| УПУТСТВО | 2 | 15 |
| УСТАВНИ ЗАКОН | 2 | 9 |
| zakon | 2 | 4 |

**Not proven as collisions: 837.** This number is kept apart from the collision figure. It breaks down as follows:

**696 mis-counted by basis:**
- 688 are chunk numbers for two acts that were re-split in November by article and paragraph (ЗАКЉУЧАК `dcc893bb` 385; УРЕДБУ `556fbcaf` 303);
- 8 are in-text references in ЗАКЉУЧАК, not headings.

**121 truly missing:**
- 117 have text in no stored row. The bulk is ПРАВИЛНИК `ce147981`, articles 100 and up: 106. The rest:
  - 5 in ЗАКОН `59adbea5`;
  - article 7 and/or 9 in four ПРАВИЛНИК acts: 7;
  - article 6 in УПУТСТВО `e316687b`: 1;
- 4 have a real heading that is welded inside another stored row: 017-2006 art. 4, ЗАКОН `59adbea5` arts. 68 and 70, УПУТСТВО `7c341aff` art. 6.

**17 lettered articles:** all in ЗАКОН `59adbea5` (8а–8ђ, 20a, 45а, 47а–в, 51а–б, 53а, 63а, 68а, 166д). None is stored under either script's letter.

**3 unresolved, probably cross-references:** ЗАКЉУЧАК art. 3, and УРЕДБУ `556fbcaf` "107" and "110", where the act's stored articles end at 11.

## Repairable via the catalog
- **45** are listed under their own uuid, with the real title; the titles are in the keys file.
- **1** is listed under another uuid: the ЗАКОН at ELI `iznos/2025/115` is Закон о финансирању локалне самоуправе, `183208d5`.
- **3 are gone** from the catalog, 342 rows, which cannot be repaired by re-downloading:
  - Zakon `52f236a9`, the 2015–2025 youth strategy;
  - ПРОГРАМ ELI `strategija/2011/80`, the 2021–2025 local self-government reform programme;
  - РЕШЕЊЕ `44ad893b`, a 2025 mandate decision.

## What a repair must delete
- **Key:** `jurisdiction='serbia' AND law_name_local IN` the 23 one-word titles. This equals exactly the 7,090 rows, and no other act uses these titles.
- **Each row carries its embedding.** There are no foreign keys, triggers or views on `legal_articles`.
- **The only ingest writes are `legal_articles` and `legal_act_parent`.**
  - `legal_act_parent`: 11 rows have one of these titles as the child.
  - Logs hold ids as history: legal_search_logs 12, rag_query_logs 9, usage_stats 4.
  - `case_law.related_articles`: 0 references to a bare title.

## Ever served?
- **Yes, but only to the owner's account.** 9 distinct rows appeared in research result lists, and 2 were retrieved as context for a document analysis (2026-11-29) and case predictions (2026-12-05).
- **None is cited in any stored answer:** the predictions and analyses from those days mention neither the bare title nor the mining rule.
- **The other 7 users with logged searches never received one.**
- **So this is housekeeping, not an incident.**
