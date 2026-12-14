# Download filename cap: acceptance and revert criteria (2026-12-14)

Written and committed before any code change is measured.

## The defect
`scripts/download-serbia-laws.py` and `scripts/download-croatia-laws.py` build each filename from the act's title. The file is first written as `<name>.partial`, which is 8 bytes longer. Any name over 247 bytes therefore exceeds the 255-byte filename limit (Linux; NTFS has the same per-component limit), and the act is skipped on every run.

The 220 acts this affects are listed in `filename-cap-targets-2026-12-14.json`:
- 214 Serbian acts that failed with Errno 22 in the full local download of 1–2 June 2026 and never succeeded;
- 2 Serbian acts seen only in CI run 36880276461;
- 4 Croatian acts.

On 2026-12-14 none of the 220 was in `legal_articles`. This was checked by source-URL UUID, by ELI URL, and by title through the downloaders' own slug rules, Cyrillic included.

## The change
- Names of ≤ 247 UTF-8 bytes are untouched.
- Longer names are cut on a character boundary and given the existing collision suffix `__<sha256(url)[:8]>.txt`. The url is the act's stable id: `viewAct/<uuid>` for Serbia, the ELI URL for Croatia.

## Revert trigger (decided now)
- Before downloading, snapshot the relative path, byte size and SHA-256 of every `.txt` under `downloads/serbia-laws` and `downloads/croatia-laws` in the main checkout (expected 11,616).
- After downloading, every snapshot entry must still exist with the same name, size and hash. The only new `.txt` files may be the capped targets.
- **If any existing filename or file changes, the code commit is reverted.**
- Also, `cap_filename` must return every one of the 11,616 existing names unchanged. If it changes even one, revert.

## Acceptance: download
- All 220 targets download.
- Each lands in a file whose name is ≤ 247 bytes.
- Each file's `Naziv:` header carries the full, untruncated title: `slugify(Naziv)` must equal the target's `full_slug` (the uncapped name recorded in the logs).
- Any mismatch is listed and judged by hand against the source page.
- A target that fails only the existing body check ("extracted text too short or missing articles") is a content failure, not a naming failure. It is listed by name and counted as not met.

## Acceptance: ingest
- Ingest only the files of the 220 targets (`--only-files`).
- **Before writing:** state the exact embedding cost; stop if it exceeds $0.50. Also confirm that no computed article id already exists in `legal_articles`; if any does, stop.
- **After writing:**
  - For every ingested target, `law_name_local` equals its file's `Naziv:` byte for byte, with the same byte length.
  - No `legal_articles` row has a `law_name_local` that is a strict prefix of a target's Naziv.

## Written down, not built
- On CI, `downloads/` is gitignored (`.gitignore:49`), so every scheduled run starts with an empty disk and writes every file as "new". The refresh hash comparison never helps there; the quarterly sync re-downloads everything from scratch every run, which is why it cannot finish in six hours.
- Splitting the schedule by jurisdiction helps. Persisting `downloads/` between runs, as a per-jurisdiction cache or artifact, is the deeper fix.

## Results, 2026-12-14

### Download
- Croatia: 4 of 4. Serbia: 209 of 216. 213 new files in all; every name is ≤ 247 bytes (longest exactly 247).
- **Revert trigger held:**
  - all 11,616 snapshot files are still there with the same name, size and SHA-256;
  - `cap_filename` returns all 11,616 existing names unchanged;
  - the only new `.txt` files are the 213 targets.
- **First pass, stopped before ingest:** 106 of the Serbian files had a one-word `Naziv:` ("Zakon" ×89, "ЗАКОН" ×6, "ОДЛУКУ" ×4, "ЗАКЉУЧАК" ×4, "ПРАВИЛНИК" ×2, "УРЕДБУ" ×1). The act page's `<title>` holds only the act type for these.
- **The fix** (commit b11a48d): when the page title is a single word or equals the listing's act type, `parse_act_html` uses the catalog listing title, the one the filename was built from. The 209 Serbian targets were re-downloaded with `--only-acts --force-refresh`; the revert trigger held again.
- **Acceptance on all 213 files**, with targets matched by uuid through `download-log.json` and by ELI URL for Croatia. This covers the 2 Serbian files whose `URL:` header is an ELI link, one of which was a bare "Zakon".
  - 183 carry exactly the listing's full title;
  - 30 carry the full title in a case form (see below);
  - 0 are bare.

### Not in the catalog any more (7 Serbian targets, not chased)
These uuids no longer appear in any of the 235 area listings. They may be repealed or moved.
aeaf6311-5798-4cc1-bae8-4d43b2f19351, 5213d402-bfbf-4948-8aa0-947cbe104ece, eb2fbc18-032c-47e7-8d20-7885107047a2,
90ba85d0-6cb8-4619-b681-797c401feaa7, 5747d247-87fb-4389-9649-38a23affd0c9, 73ba1571-7114-4cff-96c2-ec20e8baa1cc,
b43d4f2d-b79f-406b-b5ae-96516ce875ba.

### Case forms: accepted and recorded, not fixed
30 acts carry the title in the case form used on the act page, e.g. "УРЕДБУ о …" where the act is "Уредба о …".
- Names stay unique, so ids do not collide.
- A search typed in the nominative may not match them, the same shape as an open defect.
- List: `scripts/corpus/filename-cap-case-forms-2026-12-14.json`.

### Before writing
- **Already in the corpus? Checked by identifier only**, against all 6,128 distinct Serbian and Croatian source URLs: 0 of 213 by viewAct uuid and 0 by URL.
- **Against the 49 acts stored under one-word names:**
  - 0 by uuid and 0 by URL;
  - 0 whose opening 300 characters equal any of their 7,090 rows.
- **Id-collision check:** 213 acts give 2,286 articles and 2,286 distinct ids.
  - **0 of the 2,286 ids existed in `legal_articles`.**
  - 0 rows carried any of the 213 titles.
  - 0 `legal_act_parent` rows existed for those titles.
- **Undo file:** `scripts/out/filename-cap-ingest-ids-2026-12-14.json`, written before the ingest, lists all 2,286 ids with `existed_before=false`.
- **Cost:** 5,135,644 tokens (cl100k_base), $0.1027 at text-embedding-3-small. That is under the $0.50 stop.

### Ingest and proof in the database
- **Counts:** `legal_articles` serbia went from 164,329 to 166,567 (+2,238) and croatia from 22,398 to 22,446 (+48). That is +2,286, exactly the undo file.
- **Ids:** the MD5 of the sorted new ids equals the MD5 of the undo file's ids for each jurisdiction. No existing id was overwritten.
- **Names:** reading `law_name_local` back for all 213 acts, by source URL, gives a value equal to the file's `Naziv:` byte for byte, with the same byte length and the same row count: 213 of 213. No new name is a single word or bare act type; the shortest is 273 bytes.
- **Strict-prefix check:**
  - no older multi-word name is a strict prefix of a new name;
  - the only older names that are prefixes are the one-word ones (ЗАКОН, ОДЛУКА, ПРАВИЛНИК, СПИСАК, Уредба, УРЕДБУ), which prefix any title starting with that word.
- **Linker failure, not part of this change:** after all 2,286 rows were written, the post-ingest linker (`linkIngestedActs`) failed. Its `lawNamesForJurisdiction` pages every Serbian name by offset and hit a statement timeout.
  - Its only write before the failure was a delete for the first new act's name. 0 such rows existed.
  - The 213 new acts have no `legal_act_parent` rows yet.

### Written down, not built
- **Acts already in the corpus under one-word or bare names** (Serbia: 49 acts, 7,090 rows), counted on 2026-12-14:

  | name | acts | rows | ingested |
  |---|---|---|---|
  | ПРАВИЛНИК | 6 | 2,413 | 2026-11-04 |
  | Zakon | 7 | 1,967 | 2026-06-19 |
  | УРЕДБУ | 3 | 555 | 2026-11-04 |
  | ЗАКЉУЧАК | 1 | 461 | 2026-11-04 to 2026-11-12 |
  | ЗАКОН | 4 | 390 | 2026-11-04 |
  | ПРОГРАМ | 2 | 368 | 2026-06-20 |
  | ОДЛУКА | 7 | 74 | 2026-06-19 to 2026-06-20 |
  | УПУТСТВО | 2 | 44 | 2026-11-04 |
  | zakon | 2 | 22 | 2026-11-04 |
  | УСТАВНИ ЗАКОН | 2 | 19 | 2026-11-04 |
  | СТРАТЕГИЈУ, СТАТУТ, ПРАВИЛА, Уредба, РЕШЕЊЕ, НАРЕДБА, СПИСАК | 1 each | 201, 42, 34, 4, 3, 2, 1 | 2026-06-19 to 2026-11-04 |
  | filename-like names (088-2010-zakonodavni, 12-2002-2-Pravilnik, 87-1993, 24-1993, 09-2002-9-Pravilnik, 017-2006) | 1 each | 203, 109, 75, 69, 21, 13 | 2026-11-04 |

  - **Ids collide:** article ids hash `jurisdiction|law_name_local|article_num`, so acts that share a one-word name share ids, and every later act silently replaced or skipped the earlier act's articles with the same number. The 7 "Zakon" acts hold 1,967 rows with 1,967 distinct article numbers, i.e. one row per number across all 7 acts. That is consistent with shared ids overwriting each other. This is inferred from the counts; how many articles were lost has not been measured.
  - **Orphaned rows:** a future refresh with the new title rule gives these acts new ids and leaves the old rows orphaned. The repair must delete them.
- **CI:** `downloads/` is gitignored, so every scheduled run starts with an empty disk and the refresh hash never helps in CI. Persisting `downloads/` between runs is the deeper fix; splitting by jurisdiction helps.
- **The linker timeout above:** `lawNamesForJurisdiction` offset-paging over about 166k Serbian rows.
