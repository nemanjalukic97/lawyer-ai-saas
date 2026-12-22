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

---

## Failures nobody hears about: four gaps left by the OpenAI alert

Recorded 2026-12-22. Not fixed. Line numbers are from PR #21 (`claude/openai-failure-visible`), which added the alert.

### 1. No traffic means no alert

The alert (`lib/email/openaiAlert.ts`) is sent from inside a user's failed request. If nobody uses the app, nothing fails and nobody is told. On 2026-12-22 the balance ran out at 16:27 UTC, and the only failed requests found were from our own measurement run. With no other traffic, this alert would have stayed silent until the first lawyer hit the outage.

A synthetic check, meaning a scheduled small call that alerts when it fails, would be the only real monitor. None is built. It would also need its own failure to be noticed: the quarterly sync failed twice unseen because `if: failure()` does not run for a cancelled job.

### 2. A request killed at 60 seconds leaves no trace

`app/api/ai/route.ts` and `app/api/research/search/route.ts` set `maxDuration = 60`. When the platform stops the function, its catch never runs: no `[openai] call failed` line, no email, and the page shows its general error instead of the timeout text. Contracts stop their own model calls at 55 s. Predictions have no deadline of their own, so a hanging OpenAI ends this way.

### 3. Redline upload errors are in English only

`app/(app)/dashboard/redline/RedlinePageClient.tsx`: "File is too large (max 5MB)." (665), "Unsupported file type. Upload a PDF or DOCX." (677), "No readable text could be extracted from this file." (696), "Failed to extract text from file." (711), "Upload a contract and wait for extraction to finish." (740). All six interface languages see the English text.

### 4. Source previews show untranslated text with no message

When translation fails, `app/api/translate-rag-previews/route.ts` returns 502 `translation_failed`. `components/RagSourcesPanel.tsx` (request at line 60) ignores the status and keeps the original excerpt. The lawyer is not told that the text is untranslated or why.
