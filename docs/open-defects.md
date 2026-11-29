# Open defects

Recorded, not yet investigated. Each entry says what was seen, where, and how it was measured.

---

## The statute merge can discard the best vector match

Recorded 2026-11-29. Not investigated.

At `ivfflat.probes = 24` the vector arm returns the true nearest article, and the research path still drops it from its final rows. Keyword ranking and reranking push it out of the 22 rows `matchLegalArticles` returns. The vector arm found the right article and the layer above threw it away.

This is a separate defect from the probes one, and a bigger one: raising probes fixed what the vector arm finds, but not what the merge keeps.

| Query | Jurisdiction | True vector #1 (exhaustive scan) | Cosine | In vector candidates | In final 22 rows |
| --- | --- | --- | --- | --- | --- |
| `rešenje o izvršenju` | serbia | ЗАКОН о извршењу и обезбеђењу čl. 57 (`54439335-0246-47fd-93a7-5e22f1ab79b2`) | 0.5156 | yes, #1 | no |
| `nasljeđivanje po zakonu` | bih_fbih | Zakon o stvarnim pravima čl. 244 (`dcbc1fb5-4bd8-46b7-a8b3-99149ac675da`) | 0.6268 | yes, #1 | no |

How it was measured:

- True vector #1: `match_legal_articles` body run with `ivfflat.probes` equal to the jurisdiction's `lists`, `match_count 44`, threshold 0.25, no category. For the Serbian query it matched an index-free sequential scan.
- Final rows: `matchLegalArticles` with the research route's production arguments (matchCount 11, threshold 0.25, retry on, act-type penalty on, keywordRpcLimit 100), against production.
- Both articles are in `scripts/verify-research-budget.ts` as `mustInclude` entries. That script checks the vector candidates, so it passes. It does not check the final rows, and so it does not catch this defect.

Nearby, not the same: on `смеша супстанци за производњу опојних дрога` (serbia) the true vector #1, Закон о супстанцама које се користе у недозвољеној производњи опојних дрога и психотропних супстанци čl. 35, survives only as the last of the 22 rows.
