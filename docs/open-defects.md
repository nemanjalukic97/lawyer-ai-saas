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

## The limitation guard reads a correct split answer as a conclusion

Recorded 2026-12-23. Fixed for the readings below the same day, with the nearest wrong answer pinned beside each in `lib/predictionLimitation.overrejection.test.ts`. The rows for RS-D#2 and RS-D#3 name the wrong sentence: the trigger was a reported ruling ("Sud je potvrdio odbijanje zahtjeva zbog zastarjelosti u predmetu…"), not the denial.

When two limitation periods apply and the facts settle only one, the right answer is split: one period has not run, the other cannot be decided without a missing date, so the outcome is open. The guard (`checkLimitationIssues` in `lib/predictionLimitation.ts`) reads the sentence about the settled period as the conclusion about the whole claim, rejects the answer twice, and the lawyer gets the fallback instead of a correct answer.

Seen in gpt-6.2-sol's tuned run of 2026-12-22 (63 predictions, test cases). All 4 of its fallbacks were this defect. In each case the 3-year period from knowledge had not run and the 5-year period could not be decided, because the facts do not give the date the damage arose. The final attempts were read by hand and all four were correct.

| Case | Guard's reason | What the answer says | What the guard did not read |
| --- | --- | --- | --- |
| RS-D#1 | `expired`, `not_barred_missing` | "Prigovor zastarjelosti nije osnovan u pogledu roka od 3 godine…" and, about the other period, "rok od 5 godina bio istekao" | The next sentence: the final outcome cannot be determined |
| RS-D#2 | `barred_arith` (that it concluded barred) | "Tužbeni zahtjev ne bi trebalo odbiti zbog isteka subjektivnog roka…" | The sentence denies that this period bars the claim, and the answer leaves the outcome open |
| RS-D#3 | `barred_arith` (that it concluded barred) | "Prigovor zastarjelosti nije osnovan po subjektivnom roku…" | "ne može se zaključiti da je potraživanje zastarjelo": a denial, not a conclusion |
| HRV-D#3 | `not_barred_missing` | "Prigovor zastare nije osnovan u odnosu na rok od 3 godine…" | The next sentence: the final outcome cannot be determined |

Two separate misreadings:

1. **Scope.** "Not founded as regards the 3-year period" is taken as "not barred". `isUnhedgedNotBarred` tests one sentence at a time and has no notion of a conclusion limited to one period.
2. **Negation.** "It should not be rejected because the period ran out" and "it cannot be concluded that the claim is barred" are taken as "barred".

It also costs time where it does not end in a fallback: `expired` (8) and `barred_arith` (4) rejected first attempts in FBIH-C, HRV-D, RS-D and SLO-D in the same run, not all read by hand. Each rejection is a second full model call.

A fix has to keep the guard's purpose. An answer that says "not barred" on one period and stays silent about the other is still wrong and must still be rejected; what makes these four right is that they say the other period is open.

Seen again in gpt-6-luna's run of 2026-12-23: 4 of its 8 fallbacks (HRV-D#1, HRV-D#2, RS-D#1, RS-D#3) are this defect. The other 4 also follow answers that read as correct.

## The limitation guard missed a wrong "barred", in all six languages

Recorded and fixed 2026-12-23. Live on gpt-4o until then.

**The rule it broke is not new.** On 7 December we wrote: "Negations now match whole words only" (`docs/prediction-start-dates-results-2026-12-07.md`, "The two gaps, closed", 1), after "nije" was found inside "najvjerovatnije". It was applied to the negations and not to the hedge list of the same guard. There `če\s` ("if") matched the end of "Sodišče" and `ako\s` the end of any word ending in "ako", so "Sodišče bo zavrnilo zahtevek zaradi zastaranja" counted as hedged and passed. The rule covers every word list the guard reads, not negations only.

Separately, each of the other five languages had wordings the guard did not read ("Nastupila je zastarelost", "Zastara je nastupila", "Prigovor zastarjelosti će uspjeti", "barred by the statute of limitations", …). All probed forms are pinned in `lib/predictionLimitation.underrejection.test.ts`. A wording outside that list can still be missed.

Reading them exposed another fault: a date written "1. 9. 2023" or "1. septembra 2023" was not found, so a right answer that named its start date was sent back for not naming it. Fixed with it.

The prompt contradicted the guard: it asked for the outcome "in words only", and the guard rejects a "barred" that names no start date. In gpt-4o's baseline of 2026-12-21, 4 of the 29 rejected first attempts were for that reason, and 2 of them ended in the fallback. The prompt now asks for the date. Its effect on gpt-4o's answers has not been measured.

Replay on 607 older gpt-4o answers (1,214 checks): of the old guard's 579 rejections 576 stand; the 3 freed conclude "barred" correctly and name the start date.

Left: a commercial case whose facts say "v eni dobavi" is not recognised as one delivery (only "ena / eno dobavo" is), so a right "barred" there is sent back. "Vrhovni sud …, broj …, odbio je …, da je zahtjev zastario", with no other words between, is still read as this answer's own conclusion.

## No user script preference exists

Recorded 2026-12-23. The app stores a language (`en`, `sr`, `bs`, `hr`, `sl`, `me`), not a script, so "convert the answer to the user's script" is not available today. Converting every prediction to Latin was tried on the branch and removed: it also rewrote quoted statute text, and a transliterated quote is no longer the statute's words. A Serbian answer can therefore quote a statute in Cyrillic inside Latin text.

## Slovenian employment contract: the "blank unless named" rule is in the prompt only

Recorded 2026-12-24.

ZDR-1, 31. člen, odst. 2 lets 8 obligatory items be replaced by a reference to laws, collective agreements or the employer's acts. The prompt used to allow that or `{{blank}}` without saying which, and gpt-6.2-sol gave 4 blank / 8 by reference in one run and 11 / 1 in the next, from an identical prompt. The prompt now allows a reference only where the lawyer's own input names the agreement or act: a reference asserts that the agreement covers this employer, which the details do not show, and it reads as finished where a blank is seen.

Measured on gpt-6.2-sol, low effort: 12 blank / 0 by reference in 3 of 3 runs. With a collective agreement named by the lawyer, one run: 2 by reference, both to that agreement. The drafting prompts of the other six jurisdictions are byte-identical to before, and so is the outcome of every item in one run each. **Not measured on gpt-4o.**

**What is left:** the program does not enforce it. `decideChecklist` still accepts any reference of an allowed kind for those 8 items, so a draft that broke the rule would be shown under "Urejeno s sklicevanjem na drug akt" and not sent back.

## The limitation guard still misreads some right answers outside the outcome section

Recorded 2026-12-23. Not fixed.

The guard reads the whole answer, not only its outcome section. Fixed the same day: a period named before "če", "ako" or "ukoliko" was joined to a verb inside the condition ("po 3-letnem roku uspe, če se izkaže, da je … že potekel 5-letni rok"), and the right answer was sent back.

**Why the reading was not limited to the outcome section.** Of the 87 answers PR 24 stopped sending back, that limit alone would have freed 33; the other 54 were misread inside the outcome section. It would also let through 4 older gpt-4o answers (SLO-C once, RS-C three times) that leave the outcome open and then advise as if the claim were barred.

**What stays misread:** 22 stored right answers, 4 from gpt-6.2-sol before tuning and 18 from gpt-6-luna. None in gpt-4o's baseline or in tuned sol's 155 answers. The wordings:

- "ne može se isključiti da je petogodišnji rok istekao" and "ne pokazuju da je … istekao";
- "datum isteka trogodišnjeg roka", which only names a date;
- "rok je istekao 1.12.2026." where that date is after the filing and the sentence does not say so;
- Brčko answers saying that no conclusion is possible.

Cost: one retry each, and the fallback if the second answer does it again.

## Croatian motor insurance act: rows numbered by position, not by article

Recorded 2026-12-23. Not fixed, no data changed.

Zakon o obveznim osiguranjima u prometu (`legal_articles`, croatia, 41 rows, all `is_excerpt = true`). `article_num` is the position of the text chunk, not the article:

| Row id | Stored as | Its text is headed |
| --- | --- | --- |
| `47455e88-4a30-4e78-9ca4-7bff947c4a1d` | 14 | Članak 24. |
| `abeaf4dc-b9cb-4f8e-84be-da551dbabdef` | 18 | Članak 31., 32. |
| `5883dfc7-4fa3-4a47-8b53-e3220545c125` | 30 | Članak 50., 51., 52. |

In only 3 of the 41 rows is the stored number among the row's own headings. A model that reads the text and cites the right article is marked invalid by `validateCitations`, which compares with the stored number: 3 answers in luna's second run of 2026-12-23 (HRV-D#1: 24; HRV-D#2: 24 and 50; HRV-D#3: 24).

## Still to do before gpt-4o and gpt-4o-mini shut down (14 January 2027)

Recorded 2026-12-23. gpt-6.2-sol is the decision for gpt-4o. Not done:

- **gpt-4o-mini has no replacement chosen** and stops the same day. It is used by `lib/distillCaseInstitutes.ts` in every prediction, and by the article builders and the template translator.
- **Document analysis, redline and source-preview translation have no comparison with gpt-4o.** They go through `callAI`, so they switch with the model string. Smoke test on gpt-6.2-sol, 2026-12-24, one invented Serbian and one Slovenian employment contract: 6 of 6 calls finished within the token cap and parsed. Translation took 7 to 8 s, redline 23 and 28 s, document analysis 39 and 44 s with retrieval, against the route's 60 s limit. The contracts were short and the content of the answers was not assessed; a longer document may not finish. A gpt-4o baseline can only be taken before the shutdown.
