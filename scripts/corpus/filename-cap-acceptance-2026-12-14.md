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
