# Parked: keyword stage 1 exact-first (V0)

Parked 2026-11-30. Not merged, not deleted. Do not merge as it stands.

## What this branch does

The keyword phrase stage sends exact and stem patterns together, and
`search_legal_articles_keyword` keeps 100 rows ordered by `id` alone, so UUID
order decides which rows are scored. This branch sends the exact patterns in
`p_exact_patterns` so exact-phrase rows are kept first ("V0").

## Why it is parked

Page 1 was read for substance on the nine queries where V0 changes it.
The result is mixed: **4 better, 4 worse, 1 unchanged**.

- Better: rešenje o izvršenju (Serbia), rješenje o izvršenju (FBiH),
  denarna kazen (Slovenia), ugovor o zakupu (Serbia).
- Worse: naknada štete (Serbia, clearly), naknada štete (Croatia), odpoved
  pogodbe o zaposlitvi (Slovenia), zemljišne knjige (FBiH).
- Unchanged: privremena mjera (Montenegro).

It wins where the phrase names a legal instrument (rešenje o izvršenju,
denarna kazen): the defining articles contain the phrase verbatim (ЗИО 40,
66; ZIP FBiH 39; KZ-1 47).

It loses where the phrase is ordinary vocabulary (naknada štete): incidental
exact mentions fill the 100 slots, and the articles that state the rule in an
inflected form (ZOO 185, 189, 567 say "накнаду штете", "Уговором о закупу")
are never fetched. It also loses where a law exists as both an official and
a consolidated text: exact-phrase duplicates crowd distinct rules off page 1.

## What it needs before it can ship

One of:
- inflection-aware matching, so an article earns the exact band in its own
  grammatical case; or
- deduplication of official and consolidated texts.

Measured and rejected on the way: separate exact/stem budgets (V2b, also
needs the TypeScript cap raised to 200; recovers only ZOO 567, by 0.003, for
up to +0.6 s), a 30-slot stem reservation (V3), and band changes on the V0
pool (they cannot reach rows that are never fetched).

## The live migration

`20261130200000_keyword_stage1_exact_first.sql` is applied on the live
database and stays. `p_exact_patterns` defaults to NULL, and with NULL the
function returns exactly the old order (verified for both stages), so
production is unaffected until this TypeScript ships.

What shipped instead: the statute stem bonus 0.27 on master (ce2d745).
