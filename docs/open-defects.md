# Open defects

Recorded, not yet investigated. Each entry says what was seen, where, and how it was measured.

---

## The statute merge can discard the best vector match

Recorded 2026-11-29. Not investigated. Corrected 2026-11-30.

At `ivfflat.probes = 24` the vector arm returns the true nearest article, and the research path still drops it from its final rows. Keyword ranking and reranking push it out of the 22 rows `matchLegalArticles` returns.

This is a separate defect from the probes one: raising probes fixed what the vector arm finds, but not what the merge keeps.

**The nearest vector is not the legal answer.** The "True vector #1" column below records the row whose embedding is closest to the query. Nobody read it to check that it answers the query. Read, two of the three are not answers at all, and the third is a narrow side rule. The right-hand column gives the articles that answer each query, chosen by reading the text. Do not use the left column as a test target. `scripts/verify-research-budget.ts` did, and its assertions passed on the wrong rows.

| Query | Jurisdiction | True vector #1 (exhaustive scan) — not an answer | Cosine | In vector candidates | In final 22 rows | What the row says | Article that answers the query |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `rešenje o izvršenju` | serbia | ЗАКОН о извршењу и обезбеђењу čl. 57 (`54439335-0246-47fd-93a7-5e22f1ab79b2`) | 0.5156 | yes, #1 | no | Several enforcement means named in one rešenje: a narrow side rule | ЗИО čl. 40, basis for issuing a rešenje o izvršenju (`5fa2f73f-f18f-4591-8b90-dc833d80093f`); ЗИО čl. 66, its content (`8c92c77e-a7b5-410f-939b-55cd44ae148a`) |
| `nasljeđivanje po zakonu` | bih_fbih | Zakon o stvarnim pravima čl. 244 (`dcbc1fb5-4bd8-46b7-a8b3-99149ac675da`) | 0.6268 | yes, #1 | no | Personal servitudes cannot be transferred or inherited: not about intestate succession | Zakon o nasljeđivanju FBiH čl. 8, "Nasljeđivanje na osnovu zakona / Krug zakonskih nasljednika" (`7997208c-da7f-45d2-ac96-91126c0209d1`) |
| `смеша супстанци за производњу опојних дрога` | serbia | Закон о супстанцама које се користе у недозвољеној производњи опојних дрога и психотропних супстанци čl. 35 (`bfefc37d-d5c4-4544-a261-edc5558d9364`) | 0.538 | yes, #1 | last of 22 | The law's entry-into-force clause | The same law's definitions article, "1а) смеша је мешавина или раствор две или више супстанци" (`411811b0-0971-429c-be24-ef50a6860a96`). Its `article_num` is empty, so it cannot be cited by number |

How it was measured:

- True vector #1: `match_legal_articles` body run with `ivfflat.probes` equal to the jurisdiction's `lists`, `match_count 44`, threshold 0.25, no category. For the Serbian query it matched an index-free sequential scan.
- Final rows: `matchLegalArticles` with the research route's production arguments (matchCount 11, threshold 0.25, retry on, act-type penalty on, keywordRpcLimit 100), against production.
- Answers: read from `text_local` on 2026-11-30.

What happens to the answers (2026-11-30, same production arguments):

- ЗИО čl. 40 and čl. 66 contain the exact phrase but are never fetched by the keyword arm. 498 Serbian rows match the phrase or stem patterns. `search_legal_articles_keyword` returns 100, ordered by `matched_count DESC, contiguous DESC, id`. Phrase rows tie on the first two keys, so UUID order picks the 100. Had they been fetched, each would score about 0.83 (cosine 0.53 + exact bonus 0.30).
- ZN FBiH čl. 8 says "na osnovu zakona", not "po zakonu", so it earns the partial keyword bonus (0.175), not the stem bonus (0.25). It finishes 15th at 0.7946, 0.0395 below the 10th row.
- The Supstance definitions row finishes 6th, so it is on the first page.
