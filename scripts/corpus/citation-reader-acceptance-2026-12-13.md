# Article reader: inflected forms — acceptance and revert criteria

Written and committed 2026-12-13, BEFORE the change to `extractArticleReferences`
(lib/legalRag.ts) and before any measurement of it.

## What is measured on

Only the rescued answer text in the main checkout:
`scripts/out/rescued-2026-12-13-audit-answers--*` (35 files, 770 distinct
prediction answers) and `scripts/out/rescued-2026-12-13-citation-inventory-db-answers-44.json`.
Per-occurrence: the inventory's wide net (every word beginning čl / чл, with a
number before or after it); the reader function is called on each citation span.
Per-answer: the reader is called on the whole answer text.

Baseline from the inventory (sr, BCMS, hr, sl): 1,620 article numbers seen,
314 missed, of which 289 are inflected forms of the article word
(članu / člana / članom / členu / člena).

## Acceptance

1. All 289 inflected misses are read after the change.
2. Every occurrence of the article word that carries no number (about 80 in the
   inventory; the exact figure comes from the baseline run) is still not read as a
   citation. "članova", "članovima", "članci" and friends never match.
3. A citation requires a number. The word alone is not a citation.

## Revert trigger (decided now, not negotiable)

If even ONE of the 1,620 article numbers the reader returns today, per occurrence,
is not returned after the change, the change is reverted. The same holds per
answer: every number the reader returns today on a whole answer must still be
returned.

## Ranges (decision by the owner, not reopened)

"čl. 387–393" asserts seven articles; after the change every article in the range
is read. The measurement reports both with and without range expansion, so that
the change in the invalid-citation count can be attributed to inflected forms
versus ranges.

## Stated limits

- The sample contains no Cyrillic at all. The Cyrillic forms (Члан, члана, члану,
  чланом, чл.) are tested only on typed strings, not on real answers.
- Slovenian number-first "352. člen" never appears in model output (0 of 117
  Slovenian answers); it is tested only on typed strings. It can arrive through a
  quoted source because articleCitationLabel prints it.
- Shape only: this does not check whether a cited article exists in the corpus or
  whether it supports what the answer claims. rag_query_logs and what gets stored
  are not touched.
