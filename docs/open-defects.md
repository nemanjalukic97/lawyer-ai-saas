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

### 2. A request killed at the platform limit leaves no trace

`app/api/ai/route.ts` sets `maxDuration = 85` (60 until the contract deadline was raised) and `app/api/research/search/route.ts` sets 60. When the platform stops the function, its catch never runs: no `[openai] call failed` line, no email, and the page shows its general error instead of the timeout text. Employment contracts from the wizard stop their own model calls at 80 s. Everything else on the AI route, predictions included, has no deadline of its own, so a hanging OpenAI ends this way.

### 3. Redline upload errors are in English only

`app/(app)/dashboard/redline/RedlinePageClient.tsx`: "File is too large (max 5MB)." (665), "Unsupported file type. Upload a PDF or DOCX." (677), "No readable text could be extracted from this file." (696), "Failed to extract text from file." (711), "Upload a contract and wait for extraction to finish." (740). All six interface languages see the English text.

### 4. Source previews show untranslated text with no message

When translation fails, `app/api/translate-rag-previews/route.ts` returns 502 `translation_failed`. `components/RagSourcesPanel.tsx` (request at line 60) ignores the status and keeps the original excerpt. The lawyer is not told that the text is untranslated or why.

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

This differs from invented values (E10), which have both: the prompt forbids them, and the program compares every stated value with the lawyer's input, marks the rest "unverified", asks for one redraft and shows the lawyer what remains. The Slovenian rule has the prompt and nothing behind it.

## The 55-second contract deadline has fired, and an invented term stayed in the contract

Recorded 2026-12-24.

**Changed 2026-12-28, not yet confirmed on production:** the deadline is 80 s and the route's `maxDuration` 85 s. The number comes from the slowest value of each phase over the 23 employment contracts logged on gpt-6.2-sol: 4.1 s before the first call, draft 18.2 s, check 17.4 s, redraft counted as a full draft 18.2 s, second check 17.4 s, together 75.3 s. **Only 2 of the 23 needed a redraft, both Slovenian (53.8 and 54.2 s in all), and the whole case for 80 s rests on those two.** The other 21 ended within 37.5 s, half of them within 25 s, and fit under 55 s. It does not make a contract faster. The slow part is still that a redraft rewrites the whole contract and checks all of it again.

**Correction.** The descriptions of PR 7 and PR 8 say the 55-second deadline "has never fired in a real run". That is no longer true. This register did not carry the line.

**What happened.** 24 December 2026, a measurement run of the route's own functions on gpt-6.2-sol with invented parties, not a lawyer's contract. Slovenian employment contract, collective agreement named in the lawyer's instructions:

1. The first draft said "Plačilno obdobje je en mesec". Nobody gave a pay period.
2. The program marked it "unverified" and asked for a redraft, which came back in 13.7 s with the pay period left blank, as it should be.
3. The check of that redraft was cut off when the 55 seconds ran out. An unchecked redraft is not used, so the first draft was returned, with the invented pay period in it.

The panel names the term to the lawyer as not coming from their input. That is the only thing left between it and a signed contract. Since 2026-12-28 the panel also says that the automatic correction was not completed, and that the contract can be generated again once this version is saved or downloaded, because generating clears it from the screen.

**Why now.** gpt-6.2-sol's slower calls made a dormant failure live. A contract that needs a redraft makes four calls: draft, check, redraft, check.

| | gpt-4o, 21 December | gpt-6.2-sol, 22 to 24 December |
| --- | --- | --- |
| Without a redraft, slowest | 16 s | 38 s |
| With a redraft | 27 s (1 contract) | 51 s, and cut off at 55 s (2 contracts) |

The two gpt-6.2-sol contracts with a redraft ran while two others were being drafted, which may have slowed them; the 38 s one ran alone.

**First contract on production after the swap,** 24 December, Slovenian employment contract, run alone: 54.5 s at the browser, 53.8 s on the server. It was redrafted, and the redraft was checked and used, just inside the deadline. So the slow path does not need other contracts running beside it.

So on gpt-6.2-sol a redraft, which exists to remove invented or missing terms, has little or no time to finish. gpt-6.2-sol has answered in production since PR 27 (`973cace`).

## The contract page cannot say which phase it is in, and why that is left so

Recorded 2026-12-28. Scoped, deliberately not built.

While a contract is generated the page shows a spinner and one static line: usually 15 to 40 seconds, longer when the program has to correct the contract. The 21 employment contracts logged on gpt-6.2-sol without a redraft took 16 to 38 s, median about 25; the two with a redraft took 54 s. Other contract types have only two logged runs on that model, 18 and 21 s.

The server knows the phase (searching the law, drafting, checking, correcting), but `/api/ai` sends one reply at the end. Showing the phase means streaming the reply.

**The blocker is not effort. It is what happens to errors.** Once the first byte is sent, the status code is fixed at 200. A failure after that (no OpenAI credit, a timeout, a contract that fails validation, the platform stopping the function) can no longer be a 503, 504 or 422. It has to travel inside the stream, and when the platform stops the function, nothing is sent at all. A page that mishandles either case shows a partial contract with no error. That would add a new silent failure to the feature that produces documents people sign, in exchange for a progress message.

**If this is taken up again:** the page must treat a stream without an explicit final "complete" line as a failure, and must show no contract text before that line. Messages that change on a timer are not an alternative: they would claim a phase the page does not know.

## A successful regeneration still replaces the previous contract

Recorded 2026-12-28. Scoped, not built. The Generate page got the same fix for a failed regeneration. There a successful one also replaces the document on screen, but the page saves each document automatically, so the previous one should be among the saved documents.

**Fixed the same day:** a regeneration that failed used to leave nothing, because the contract was cleared when it started. It now stays until the new one arrives, marked as the old version, and can be opened again to save or download.

**What is left:** when the regeneration succeeds, the new contract replaces the old one. If the old one was not saved or downloaded, it is gone.

**The warning in the panel stays until this is built.** "Save or download this version first" (`redraftUnfinished`, six languages) is now only about this case, and nothing else covers it.

**What it would take:** keep the last version beside the new one, as one unit: the contract, its content check, its sources and what the form held when it was generated. Add a button to switch between the two. Browser state only, no server or database change; it would last until the page is closed or reloaded.

**The party-names trap.** Saving used to take the party names, the title, the contract type and the jurisdiction from the form, not from the contract. Change the employee's name after generating, and the old contract would be saved under the new name. Keeping the old contract after a failed regeneration made that easy to reach, so it is fixed: `generatedFrom` in `ContractsWizardPage.tsx` holds what the form had at generation, and saving and file names read it. A second kept version needs its own `generatedFrom`; sharing one brings the trap back.

## Generate asked for the parties twice and told the model a name was missing when it was given

Recorded and fixed 2026-12-28. The form now asks for each party once, by role, as the contract wizard does. A test fails if a type asks twice again (`lib/generateFormFields.test.ts`).

The form asked for "Party 1" and "Party 2" (required) and then, by document type, for the same people again: employer and employee, landlord and tenant, seller and buyer, service provider and client, principal and agent (all optional). Fill in only the required ones and an employment prompt said:

    - Party 1 full name: Alfa d.o.o.
    - Employer Name: not given — write {{blank}} where it belongs

What it cost on Generate was never measured.

**The number this section first gave was incomplete.** Contradictory instructions had cost us before, on predictions: the prompt asked for dates "in words only" while the limitation guard required the start date. This section said that removing the contradiction took fallbacks on gpt-6.2-sol from 19 of 63 to 4. Recounted 2026-12-28 from the stored answers:

| gpt-6.2-sol, the same 63 predictions | Fallbacks |
| --- | --- |
| Unchanged app, 22 December | 19 |
| Date instruction fixed **and** reasoning effort set to low, 22 December | 4 |
| Limitation guard's misreadings also fixed (PR 24), 23 December, run in two parts: 13 and 50 | 0 |

So 4 and 0 are both right, for different states. The step to 4 had two changes in it and cannot be credited to the prompt alone; the step to 0 is the guard's, not the prompt's.

## A Generate tab opened before the PR 40 deploy shows an error until it is reloaded

Recorded 2026-12-28. Accepted, not fixed. Since PR 40 the server refuses a contract request that does not name its contract type (400). A Generate page loaded before that deploy does not send one, so generating from it fails until the page is reloaded. A document already on that page stays there. Nothing is lost and no AI call is made. It ends by itself as old tabs are closed.

## Generate's help text promises standard clauses for empty fields

Recorded 2026-12-28. Not fixed. Under the form it says "Legantis will fill in standard clauses" when a field is left blank (`generate.form.details.help`, six languages). The prompt does the opposite: a missing detail is left as a line to fill in by hand, and in an employment contract the check then lists it.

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

- **gpt-4o-mini: measured 2027-01-02, next entry, not decided.** It stops the same day. It is used by `lib/distillCaseInstitutes.ts` in every prediction, and by the article builders and the template translator.
- **Blocked on OpenAI credit, 2026-12-30:** choosing and measuring that replacement, and measuring the new citation rules (next entry).
- **Document analysis, redline and source-preview translation have no comparison with gpt-4o.** They go through `callAI`, so they switched with the model string. Smoke test on gpt-6.2-sol, 2026-12-24, two short invented contracts: 6 of 6 calls finished within the token cap and parsed. Translation took 7 to 8 s, redline 23 and 28 s, document analysis 39 and 44 s with retrieval. The content of the answers was not assessed. A gpt-4o baseline can only be taken before the shutdown.

## Replacing gpt-4o-mini in the prediction's search phrases: measured 2027-01-02, not decided

Only `lib/distillCaseInstitutes.ts` is live: one call in every prediction, which turns the facts into a short search phrase. If it fails, the prediction still runs, on the statutes found from the facts alone. That failure is silent for the lawyer. The other five uses are one-off translation scripts (four article builders and the template translator), not run by the app.

**What is measured.** 28 invented cases, four in each of the seven jurisdictions, each with its governing articles fixed before any model ran and checked to exist in our corpus. Three runs per model. Then the app's own retrieval with the phrase, and whether a governing article is among the statutes the prediction gets. gpt-4o-mini runs on the same cases, because after 14 January it cannot.

**A replacement is accepted only if all of these hold:**

1. No failed, cut-off, empty or unreadable answer in 84 calls, and no call over the 4-second limit that exists today.
2. The phrase leads to no legal area (and is thrown away) no more often than with gpt-4o-mini.
3. A governing article reaches the prediction in at least as many of the 84 runs as with gpt-4o-mini.
4. No case where gpt-4o-mini finds it in all three runs and the replacement in none, unless the phrase is read and is right.

**Result**, 336 calls, $0.10, 28 invented cases:

| | gpt-4o-mini | gpt-6-luna, no reasoning | gpt-6-luna, low | gpt-6.1-terra, no reasoning |
| --- | --- | --- | --- | --- |
| Failed, cut off, empty or unreadable | 0 | 0 | 0 | 0 |
| Time, middle / slowest (limit 4 s) | 1.0 / 1.8 s | 1.1 / 2.0 s | 2.1 / **4.04 s** | 1.8 / 2.7 s |
| Phrase thrown away, no legal area, of 84 | 42 | **44** | **43** | **46** |
| Governing article reaches the prediction, of 84 | 42 | 55 | 57 | 55 |
| Governing article found in all three runs by gpt-4o-mini and never by this model | | none | none | none |

**No candidate passes all four.** gpt-6-luna without reasoning misses only rule 2, by 2 of 84. It also passes rules 1, 3 and 4. With low reasoning one call ran over the limit and it changes its phrase between runs in 20 of 28 cases, against 6 without.

- The reasoning setting must be sent: gpt-6-luna's default is medium, and the call has 4 seconds and 120 output tokens. `max_tokens` must become `max_completion_tokens`.
- **Limits:** invented cases, one short text each; the retrieval ran on production's statutes, the model calls from a laptop. No finished prediction was compared. 11 of the 28 cases are found from the facts alone.
- The translation scripts were not measured. They stop working on 14 January if run again as they are.

## Half of the prediction's search phrases are thrown away

Found 2027-01-02 in the measurement above, older than it. `lib/predictionRag.ts` searches with the phrase only if a word list recognises its legal area. For 42 of 84 phrases it does not, with gpt-4o-mini, and the phrase is dropped without a trace on the page. Among the dropped: "primanje mita", "prevara", "pravo na nužni dio", "materijalni nedostaci prodane stvari", "varstvo in vzgoja otroka". The case type the lawyer chose is known at that point and is not used.

Measured, not built: if the chosen case type stood in when no area is recognised, a governing article would reach the prediction in 54 of 84 runs instead of 42 with gpt-4o-mini, and in 64 instead of 55 with gpt-6-luna without reasoning. The extra search takes time in those predictions; that was not measured.

## The limitation guard rejects correct answers: two misreadings fixed 2027-01-02, 41 of other kinds open

The guard sends a draft back when it concludes "time-barred" without support, or states a limitation period that is not in the sources. It reads the draft with text patterns. Two misreadings are being fixed:

1. **A denied conclusion read as the conclusion.** "Nema osnova za zaključak da je potraživanje zastarelo" was read as "zastarelo".
2. **A period from the case facts read as a limitation period.** "Otkazni rok od 30 dana" was read as a limitation period of 30 days.

**Today's state**, measured by replay with no model call, before any change:

| Stored answers | Drafts | Rejected | Rejected wrongly |
| --- | --- | --- | --- |
| Citation replay, gpt-6.2-sol, 2027-01-02 | 88 calls, of which 11 rejected | 11 | 11 |
| Model runs, 21-22 and 23 December 2026 | 557 | 121 | 51 |
| Older gpt-4o audit answers, with a claim kind | 607 | 286 | not judged one by one |
| The same 607 without a claim kind | 607 | 289 | not judged one by one |

The other 70 of the 121 follow the guard's rules: 52 give no start date beside the conclusion, 13 conclude on a start date that the facts block lists as missing, 5 others.

**The fix does not ship, or is reverted, if any of these holds:**

1. An answer that breaks a rule is freed. Every freed answer is read one by one; an unchanged count is not proof.
2. Any stored answer that passes today is rejected, unless reading it shows a real error.
3. Any of the 11 wrong rejections remains.
4. A planted violation passes: a real conclusion next to a denial, "nema sumnje da je zastarelo", "ne menja zaključak da je zastarelo", or a limitation period that the facts happen to mention.
5. Live: a prediction ships with an unsupported "time-barred" that the guard before the fix would have stopped.

The remaining wrong rejections of other kinds are counted and listed, not fixed here.

**Result, 2027-01-02.** Replay of the same stored answers through the guard before and after the fix, no model call. Today's log is reproduced exactly: 74 of 74 drafts that go through the guard.

| Stored answers | Rejected before | Rejected after | Wrong before | Wrong after | Right rejections kept |
| --- | --- | --- | --- | --- | --- |
| Citation replay, gpt-6.2-sol | 11 | 0 | 11 | 0 | there were none |
| December model runs, 557 | 121 | 111 | 51 | 41 | 70 of 70 |
| Older gpt-4o, with a claim kind | 286 | 285 | not judged | not judged | 1 freed, read: right |
| Older gpt-4o, without | 289 | 288 | not judged | not judged | the same answer |

- **Freed answers:** 11 of today's drafts, 10 December answers and 1 older one. Each was read on its own and is right on limitation. No stored answer is newly rejected.
- **The guard still catches the opposite:** in each of the 21 freed drafts and December answers the denial, or the notice period, was turned into the claim it was mistaken for. All 21 are sent back.
- **Cost of the false alarms:** in today's run, 10 second calls, 142 seconds of waiting in all (about 14 s per answer) and about $0.25. In production neither misreading has happened yet: 0 of 1,301 logged answers, of which 3 are from gpt-6.2-sol.
- **One new catch:** "nema osnova za zaključak da je zastarelo" is now sent back when the facts establish that the claim is barred and the defendant has invoked it. Before, it was read as agreement.
- **Accepted gap:** a term from the case facts, repeated in a sentence that names neither limitation nor a limitation article, is no longer questioned. A "time-barred" conclusion is still checked on its own.

**Still open: 41 wrong rejections of other kinds in the December runs**, 35 from gpt-6-luna, which is not used, 5 from gpt-6.2-sol with an earlier prompt and 1 from gpt-4o. **Live exposure is therefore about 6 of the 41.** They are false alarms: each costs a second call, and at worst the program-written text replaces a right answer.

| Misreading | Answers |
| --- | --- |
| "If it is found that five years have passed …" read as "five years have passed" | 13 |
| The end date of a period, named as a date or a task, read as "has expired" | 6 |
| A court decision or a comparison read as this answer's conclusion | 6 |
| The computed elapsed time ("… and 29 days") read as a limitation period | 4 |
| The computed elapsed time read as an expired period | 3 |
| A term from another article (loan, repeated claim) read as a limitation period | 3 |
| "Not barred under the 3-year period, the rest is open" read as "not barred" | 2 |
| "Ten years have not passed" read as "ten years have passed" | 2 |
| Other | 2 |

**Found while reading:** "moguć" matched inside "omogućava", so a conclusion passed as hedged. Closed the same day with all the others, see the next entry.

## Word stems matched inside other words in the limitation code: closed 2027-01-02

The guard and the code that reads the case facts match word stems. Where a stem has no word boundary before it, it also matches inside a longer word. First seen as "če" inside "Sodišče", then "nije" inside "najvjerovatnije", now "moguć" inside "omogućava". Each was fixed alone; this entry is about all of them.

**Today's state (master `416e25f`), before any change**, measured with no model call:

- A parser over every pattern in the four files of the limitation code (`predictionLimitation`, `limitationTerms`, `limitationClaim`, `limitationDates`) finds 184 different patterns. 64 have a word that may start inside another word; 29 of those read only our own messages, a piece already matched, or are wrapped in a boundary when they are used.
- **18 planted conclusions** that stand behind such a word, in Latin, Cyrillic, Slovenian and English: 18 are not read as conclusions.
- **Facts read wrongly** because of it: the date of an appeal ("pritožba") taken as the date of the claim ("tožba"); "proističe" taken as "ističe", so the limitation defence counts as raised; "dobavljač" and "računar" taken as one delivery; "petnaestogodišnji" read as 5 years and "tridesetogodišnji" as 3.
- `\b` is no boundary for Cyrillic letters, so a Cyrillic "рок" and Cyrillic months were never read.
- Stored answers: 74 drafts of 2 January, 0 rejected; 557 December answers, 111 rejected, 41 of them wrongly; 607 older gpt-4o answers, 285 rejected with a claim kind and 288 without.

**The change does not ship, or is reverted, if any of these holds:**

1. A planted conclusion behind one of these words still passes, or a control sentence changes its reading.
2. Any of the 74 drafts is rejected, or any stored answer is newly rejected although it is right on limitation. Every newly rejected answer is read one by one.
3. A stored answer rejected today is freed although it breaks a rule. Every freed answer is read one by one.
4. The facts read from a stored case change, except where the old reading was wrong.
5. The parser still finds a pattern whose word may start inside another word, outside a short written list of intended compounds.
6. Live: a right prediction is sent back, or a fallback is shown, because of a reading that the guard before this change did not have.

**What was matched inside other words**, by what it did. All are whole words now, with their endings:

| Read for | Words | Example of what it matched by mistake |
| --- | --- | --- |
| A hedge, so the conclusion passed (**permissive**) | moguć, mogao / mogla / moglo, možnost, eventual, morebit, rizik, tveganj, izbjeg, izogni, ukoliko, and the Cyrillic ones | omogućava, onemogućena, nemogućnost; pomogla, premogla; nezmožnost |
| A question or condition, so the conclusion passed (**permissive**) | znan, jasn, ocen, ugotov, presod, določ, odvis, vprašanj, napoved before "ali" | priznanje, ali …; saznanja, ali …; jasna, ali … ("ali" is "but" there) |
| A court decision, so the conclusion passed (**permissive**) | presud, odluk, sodb | none seen |
| A named period, which hid the next one (**permissive**) | godišnji, letni | maloletni, dugogodišnja |
| The case facts (**permissive**) | ističe, pozva, prigovor; isporuka, račun, dobava; tužba, tožba, podnet | proističe; dobavljač, računar, računalnik; pritožba, protivtužba, podnesak |
| The number of years | peto, tro, tri, deseto | petnaestogodišnji read as 5, tridesetogodišnji as 3 |
| A conclusion or a rule (strict) | zbog, zaradi, prigovor, ugodi, terjatev, nastupil, zavrn, zastar, time-barred | none seen |
| "Not barred", "cannot be determined" | not, malo, utvrdi, oceni, dat | nije datiran |
| Dates, articles, headings | months, rok, član, punoljet, opšti, šteta | student 2020, majke 1990; Члан 37 in Члан 37а; uopšte |

Three whole words meant something else and are closed too: "ugovor" is the defence in Slovene and a contract elsewhere, "claims" is also a noun, "May" is also a month.

**Result**, no model call:

- **Planted conclusions: 18 of 18 are read** (0 before). All the facts above are read correctly, and whole-word hedges still hedge.
- **Stored answers:**

| Stored answers | Rejected before | Rejected after | Freed | Newly rejected |
| --- | --- | --- | --- | --- |
| Citation replay, 74 drafts | 0 | 0 | 0 | 0 |
| December model runs, 557 | 111 | 111 | 0 | 0 |
| Older gpt-4o, 607, with a claim kind | 285 | 286 | 0 | 1 |
| The same 607 without | 288 | 288 | 0 | 0 |

- **The one newly rejected answer was read and is wrong for its case:** it concludes "not barred" from a date of damage that the case does not give. "Omogućiti nastavak postupka" had hidden it.
- **Case facts:** identical for every stored case. 20,007 sentences of the stored answers were compared by program; 87 are read differently: 62 in which date is the filing date ("podnio tužbu" and "поднијета" are read now, "podneskom" is not), 23 where "ugovor" is a contract, 2 conclusions. This comparison also caught two mistakes in the first version of the change that the counts did not show (Slovene "ugovor" alone, and a period's end taken for its start).
- **The 21 inverted answers of the previous entry** are still all caught.

**It cannot come back unnoticed:** `lib/limitationWords.test.ts` parses every pattern in the four files and fails when a word may start inside another word, or when `\b` is used beside letters.

**Limits.** A stem still covers its endings ("zastar…" also reads "zastarela oprema", obsolete equipment). The stems' endings were checked against the 25,000 different words of the stored answers and their sources, not against a dictionary. The change has not run live.

**A consequence of this fix, open: glued words in badly scanned text are no longer read.** "predmetnatužba podnesena 30.10.2012." gave the filing date before, because "tužb" matched inside the longer word; now it does not. If a lawyer pastes such text, the filing date can be missed, and elapsed time is then counted to today, which the facts block says. Seen only in court decisions from our corpus; no stored case is affected.

**Found, not changed:**

- "Bez sumnje će prigovor zastarelosti uspeti" passes. Closed the same day, see the next entry.
- **Open, false alarm.** Slovenian "Obstaja možnost, da je terjatev zastarala" is sent back although it is hedged: the hedge stands before the comma, and the guard reads hedges clause by clause. Cost: a second model call.

## A hedge negated into certainty passed the limitation guard: closed 2027-01-02

The guard lets a "time-barred" sentence through when its clause holds a doubt, a possibility, a risk or a negation. "Bez sumnje", "nije sporno" and "ne može se osporiti" hold one of those words and mean the opposite: the sentence concludes.

**Today's state (master `9c1b7ec`), before any change**, no model call: of 59 written conclusions of this kind, in Latin, Cyrillic, Slovenian and English, 12 are read. Of 31 sentences close to them that are really hedged or denied ("nije bez sumnje", "nema rizika da …", "ne može se zaključiti da …"), all 31 are left alone.

**Correction to the previous entry.** "Bez sumnje će prigovor zastarelosti uspeti" passes for two reasons, not one. The word order "će prigovor zastarelosti uspeti" is not read at all, also without "bez". Both are closed here.

Stored answers today: 74 drafts of 2 January, 0 rejected; 557 December answers, 111 rejected; 607 older gpt-4o answers, 286 rejected with a claim kind and 288 without.

**The change does not ship, or is reverted, if any of these holds:**

1. One of the 59 conclusions still passes.
2. One of the 31 hedged or denied sentences is read as a conclusion.
3. A stored answer is newly rejected although it is right on limitation, or freed although it breaks a rule. Every one that changes is read, and the sentences are compared one by one, not only the verdicts.
4. Live: a right prediction is sent back because of a reading that the guard before this change did not have.

**How it works now.** The denied doubt is blanked out before the sentence is read, so any other hedge or negation in it still counts: "bez sumnje potraživanje nije zastarelo" stays "not barred".

| Class | Examples |
| --- | --- |
| Doubt denied | bez sumnje, bez dvojbe, nema dileme, nije sporno, nije upitno, ne može biti sumnje; brez dvoma, ni dvomljivo; not disputed, never in doubt |
| Cannot be denied or avoided | ne može se osporiti / poreći / izbeći; ni mogoče zanikati; cannot be denied; ništa drugo nego |
| More than a possibility | nije samo moguće nego …; nije rizik nego izvesnost; not merely possible but certain |
| Risk or possibility excluded | bez rizika, nema rizika za tuženog, bez mogućnosti naplate; brez tveganja |
| The claim cannot succeed, and why | ne može uspeti jer je …, ne može opstati zbog …; ne more uspeti ker …; cannot recover because … |
| Regardless | bez obzira na, brez ozira na |

**Result**, no model call:

| | Before | After |
| --- | --- | --- |
| The 59 conclusions read | 12 | 59 |
| The 31 hedged or denied sentences left alone | 31 | 31 |
| A second set, written after the fix: 25 conclusions read | 11 | 25 |
| The same set: 31 hedged or denied left alone | 29 | 30 |
| Stored answers rejected: 74 drafts / 557 / 607 with kind / 607 without | 0 / 111 / 286 / 288 | the same |
| Stored sentences read differently, of 20,007 | | 0 |

- **The second set found two gaps** in the first version ("sporno nije da", "ne more biti utemeljen"), and **the replay one false alarm**: "će sud odbiti prigovor zastarjelosti i razmatrati osnovanost zahtjeva" was read as the defence succeeding. All three are fixed.
- One of the 59 was replaced: "Sud smatra da će prigovor … uspeti" reports a view, which the guard leaves alone on purpose.
- **What the replay does not show:** none of these wordings decides a stored answer, so the replay proves that nothing breaks, not how often this would have helped. The written sentences prove the catch. Both sets are in `lib/deniedDoubt.test.ts`. Not run live.

**Found, recorded, not changed** (the guard is closed for now):

- **Permissive, the more important one.** "Tužba neće uspeti jer je potraživanje zastarelo" and "zahtev nije osnovan jer je potraživanje zastarelo" pass, also in Slovenian and, with "statute-barred", in English. This is not a hedge: a plain negation of the claim's success stands in the same clause as the conclusion and is read as negating it. With a comma before "jer" it is read correctly. No stored answer has this wording about a claim.
- False alarm: "The court cannot accept the limitation defence because the debt was acknowledged" is read as the defence succeeding. It was so before this change.

## New citation rules: measured 2027-01-02, kept, no credit

Written 2026-12-30, before the prompt was changed. **Measuring it was blocked on OpenAI credit** until 2027-01-02, together with choosing the gpt-4o-mini replacement (see "Still to do before gpt-4o and gpt-4o-mini shut down").

**State before the change (master `29c8c30`).** The 44 answers stored before 13 December 2026 (36 predictions, 8 analyses) were read by hand against the corpus on 2026-12-30. They hold 58 law citations: 14 SUPPORTS, **34 DOES NOT SUPPORT**, 10 CANNOT TELL.

**Restated 2027-01-02, before the run, on the set that will actually run.** Nemanja's decision: no other account's case facts or documents go to OpenAI again. They were sent once because that lawyer asked for an answer; measuring our prompt is a different purpose. This replaces "17 or fewer of 34".

**What is left out: 12 of the 44.** Nine answers belong to other accounts. Three more (28, 29, 30) are in our own account but hold another account's case, pasted in: 53 of 59 six-word runs are the same. No other input of ours shares text with another account.

| Stored answers | Inputs | Citations | SUPPORTS | DOES NOT SUPPORT | of which our old corpus text | DOES NOT SUPPORT in scope | CANNOT TELL |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ours, replayed | 32 | 39 | 10 | 24 | 5 | **19** | 5 |
| Left out, replaced by invented cases | 12 | 19 | 4 | 10 | 0 | 10 | 5 |
| Total | 44 | 58 | 14 | 34 | 5 | 29 | 10 |

**Corpus column.** Five failures (answer 20 four times, answer 15 article 215) followed hand-written articles that left the corpus in September 2026. They are out of the baseline, so their disappearance earns nothing. A new failure on those same inputs does count.

**Invented cases.** The 10 left-out failures are replaced by seven cases with the same legal questions and invented facts and parties, in `scripts/corpus/citation-replay-synthetic-2027-01-02.json`. They were written from the failing sentences, not from the documents. They have no stored baseline, so they are judged only against the old prompt on the same day, and never added to the 19.

**Both prompts run on every input**, with the same retrieved articles, model and day: the old one from `29c8c30`, the new one from production.

**Revert the new prompt if any of these holds:**

1. Our 32 inputs: DOES NOT SUPPORT is above **9** (half of 19, rounded down).
2. Our 32 inputs: it is above the old prompt's count from the same day.
3. Invented cases: it is above the old prompt's count from the same day.

If the old prompt also comes in at 9 or fewer on our inputs, the new one stays but gets no credit for the drop: the model or the corpus earned it.

**Counting.** One article in one sentence is one citation, a range is one, as on 2026-12-30. A sentence that names a gap and also says what the law is counts as DOES NOT SUPPORT. A legal rule stated with no citation and no gap is counted in its own column for both prompts, because the stored 19 never included it. SUPPORTS and named gaps are reported beside the count.

**Result, 2027-01-02.** 39 inputs, both prompts, 78 answers, all from gpt-6.2-sol. Each citation was read against the stored article with the prompt's name hidden.

| | Our 32 inputs, old prompt | Our 32 inputs, new prompt | 7 invented cases, old | 7 invented cases, new |
| --- | --- | --- | --- | --- |
| DOES NOT SUPPORT | **0** | **0** | **0** | **0** |
| CANNOT TELL | 0 | 1 | 3 | 0 |
| SUPPORTS | 164 | 113 | 41 | 18 |
| Legal rule with no citation of its own | 0 | 4 | 0 | 3 |
| Open questions named in the new wording | 0 | 39 | 0 | 12 |

- **The new prompt stays, with no credit.** None of the three conditions for reverting holds. The old prompt also came to 0, so the drop from 19 was earned by the model and the corpus, not by the prompt.
- **Corpus column:** answers 15 and 20 had no failure under either prompt. That is the corpus fix, not the prompt.
- **What the new prompt changes:** about a third fewer citations, and a fixed wording for open questions. The old prompt also says when the sources do not cover a point, in its own words.
- **The 7 uncited rules** are correct, and the article is cited in a neighbouring sentence. Counted as failures they would be 4 against 0 and 3 against 0, which would have meant reverting. They were given their own column before the run.
- **Cost:** $4.17, from the balance ($27.98 before, $23.81 after): old prompt $2.07, new $2.10, retrieval under $0.01.

Limits: one run per input and one reader. Eight of the 32 inputs are the same sales case. The claim kind was not sent, and keyword weights fell back to equal, for both prompts alike. Each prompt ran with the limitation guard of its own version.

**Found in the run: the limitation guard rejects correct sentences.** It rejected 11 drafts and was wrong each time. Seven said there is no basis for concluding that the claim is time-barred, and were read as saying that it is. Four mentioned the 30-day notice period from the case facts, which was read as a limitation period. Each rejection costs a second model call. In one answer both drafts were rejected, so the user would have received the program's replacement text and a "low" confidence level. Not fixed.

The log's meaning changed with it: from this change `valid_citations` is true for an answer that cites nothing, and `metadata.cited_articles` holds how many articles were cited. Do not compare the valid share across the change.

Left as it was: document drafting keeps its old Rule 1, whose sample (Article 30, Zakon o radu, written contract) does not match the stored Article 30 either. Drafting forbids citations inside the document, so it does not reach an answer.

## Document analysis runs close to the 60-second limit

**Changed 2026-12-28:** the limit on this route is now 85 s, raised for employment contracts. The measurements below were made against 60 s.

Recorded 2026-12-24. Not fixed, no limit changed.

One invented software contract of 43,894 characters, on gpt-6.2-sol through the route's own functions, run three times from a local machine: **46.8, 50.7 and 44.4 s** against the route's 60 s. All seven sections were present each time.

| Run | Retrieval | Model | Total |
| --- | --- | --- | --- |
| 1 | 12.2 s | 34.6 s | 46.8 s |
| 2 | 10.9 s | 39.8 s | 50.7 s |
| 3 | 9.8 s | 34.6 s | 44.4 s |

- **An uploaded document longer than this does not take longer,** because the page cuts it to 12,000 characters. Correction: this entry first called that the largest input there is. It is not. The text box can be edited and has no limit, and one saved analysis is 23,181 characters long. That size has not been timed.
- **The length of the answer decides.** The model writes about 55 to 60 tokens a second and may write 4,000, which alone is about 70 s. After 11 s of retrieval, an answer of roughly 2,700 tokens reaches the limit. These three were about 1,900 to 2,300.
- **About 8 s of each run is the case-law search:** see "Case-law keyword search hits its 8-second limit" below. Its keyword part no longer runs on this page.
- This path has no deadline of its own. At the limit the platform stops it, with no log line and no alert.

## Redline's downloaded DOCX loses everything after 12,000 characters

Recorded 2026-12-24. **Confirmed on production by downloading the file.** Since PR 30, the same day, redline refuses a contract longer than this and document analysis warns first. The limit itself is unchanged, and what follows describes the state before PR 30. Not caused by the model change.

`RedlinePageClient.tsx` and `DocumentAnalysisPage.tsx` cut the extracted text at 12,000 characters and append "[Document truncated for AI analysis due to length.]". Redline then treats the cut text as the contract, so the download is built from it.

**The test.** An invented software contract, 28 articles, 43,970 characters, uploaded on www.legantis.app, one proposed change accepted, DOCX downloaded and its text read:

- It holds 12,171 characters: articles 1 to 6 and part of 7. The rest of article 7, articles 8 to 28 and the signature block are gone.
- It ends in the middle of a word: "...datum predaje i posledicu propušta" (the original goes on "propuštanja").
- The last paragraph is the English sentence above, now part of the contract.
- The file has no tracked changes: the accepted change is ordinary text, so Word does not show what was altered either.

**What the lawyer is told.** Nothing, on either page, at upload, in the results or at download. No catalogue has a text for it, in any language. The only sign is that English sentence at the very end of the extracted text, about 5,800 pixels down on document analysis and inside a scrolling box on redline. Both pages state only the 5 MB limit.

**How many past uploads were cut** (lengths only were read):

| | Saved | Cut |
| --- | --- | --- |
| Document analyses | 8 | 3 |
| Redline sessions | 3 | 0 |

This is a minimum, not the total. Uploads that were never saved, and redlines downloaded without saving, leave no record of their length. The original length of the three cut documents is not stored either.

## The case-law keyword search is misconnected on five pages, not useless

Recorded 2026-12-24. Switched off on predictions, document analysis, redline, contracts and Generate (`lib/caseLawKeywordArm.ts`). The research page is unchanged.

**It was starved, not broken.** These pages passed it their whole prompt. It only matches a decision that contains that text, or a stemmed version, as written, so it had nothing to find.

| Page | Requests with the source recorded | Decisions | From the keyword search, alone or with vector |
| --- | --- | --- | --- |
| Predictions | 1,330 | 10,640 | 0 |
| Contracts | 109 | 727 | 0 |
| Document analysis | 7 | 35 | 0 |
| Redline | 4 | 22 | 0 |
| Generate | 5 | 24 | 0 |

Its own database query, run again on stored text:

| Text | Tried | Found any decision |
| --- | --- | --- |
| 40 characters or more | 127 | 0 |
| Short phrases of 2 to 5 words | 45 | 29 |

**Open question, not measured:** are the decisions that short phrases find relevant, and do they add anything to the vector results? Predictions already generate such phrases for the statute search (`lib/distillCaseInstitutes.ts`; the 45 above are a sample of them), and they ran in about 0.15 s (median). The other pages do not generate them today; Generate has a short label for some document types, used only by the statute search. Answer this before turning the search back on, and then give it the phrases, not the document.

## Case-law keyword search hits its 8-second limit

Recorded 2026-12-24. No longer happens on the five pages above, where this search is switched off. The research page still runs it, with the same limit. It had no entry here before; it was described only in comments in `lib/legalRag.ts`.

When it hits `KEYWORD_CASE_LAW_BUDGET_MS` (8,000), the lawyer waits the full 8 s and the keyword results are thrown away. The answer then uses the vector results only, and the page does not say so.

- **Seen on production:** the redline above, 24 December, stopped at 8,088 ms. Its case-law search took 8.3 of 18.6 s, longer than the model (6.5 s).
- Also in all three timed document analyses, from a local machine.
- **Not on every request.** Three earlier runs logged on production under document analysis (29 November and 1 December) spent 0.5, 3.3 and 1.6 s on case law. The prediction and contract run on production the same day took 1.3 and 1.6 s.
- The slow ones had long text: all four long-text tests on production on 24 December hit the limit, while the median case-law step on predictions is 0.84 s.

## Signup with someone else's address creates an account and mails them

Recorded 2026-12-29. Not fixed. Seen on production while checking signup after a migration; the account was marked for removal the same day.

- **The account exists at once.** The login and the profile, with a 30-day Firm trial, are created when the form is submitted, before anyone confirms the address.
- **The person who signed up cannot confirm it.** Only whoever owns the mailbox can, so the account stays unconfirmed. Nothing in the app removes unconfirmed accounts.
- **The confirmation mail goes to the mailbox owner.** With a `+label` address, that is the owner of the base address. Submitting the form again sends another mail: two went out here within about two minutes.
- **The opposite case was silent.** Fixed the same day; what is left is in the next entry.

Measured from the login service's log and the two rows. The log shows the mails were requested without an error, not that they arrived.

## Signing up with an address that already has an account sends no mail

Recorded 2026-12-29. The page is fixed; the mail is open.

**Fixed.** The page said an account had been created and a trial was active, to people who already had one. It now reads the same for every address, is true for each, and tells someone with a confirmed account to log in. The address is no longer in the URL, and "Request the link again" gives one answer for every address.

**Open: the mail.** Supabase has no template for "you already have an account", and it creates and sends nothing in that case (it answers with an empty `identities` list). The app would have to send it, through Resend, with a limit per address so the form cannot be used to flood someone's mailbox.

**Open: there is no password reset.** The app has no such page and no link to one, so a lawyer who has forgotten the password cannot get back in unaided. The mail above would need it.

## Checkout could not take a payment from 21 March to 29 December, and nothing said so

Recorded 2026-12-29. Checkout was fixed that day, the silence the day after.

Production held an unusable `PADDLE_API_KEY`, so every checkout failed with "Authentication header included, but incorrectly formatted". The code and the header were fine. With a new key and a redeploy, the Paddle payment window opens on production.

- **The period is the owner's account.** The logs do not reach back that far. What Paddle shows agrees with it: until 29 December 2026 its live account held no transaction at all, paid or unpaid. It now holds one unpaid draft, from the test that opened the window. A test purchase on 30 March is not in the live account, so it was made in the sandbox.
- **The likely cause is a key cut short.** A local copy of the old key had 42 characters instead of 69. The old value in Vercel was replaced before anyone could compare it.
- **Paddle's message misleads.** It gives the same "incorrectly formatted" answer for a correct header with a cut or unknown key. Check the key before the header.
- **A changed variable needs a redeploy.** The first test with the new key failed because the old deployment was still serving.
- **Nothing noticed.** The failure was written to the runtime log, which is kept for one hour, and shown to whoever clicked. No mail was sent.

### The new key expires in March 2027: two of three warnings are in the code

1. **Built 2026-12-30.** When Paddle refuses the key or its permissions in the checkout or confirm route, or the key is missing, support gets one mail, at most one an hour, through `service_alerts` under the key `paddle` (`lib/paddleFailure.ts`).
2. **Built 2026-12-30.** The daily trial job makes one read-only Paddle call with the same alert, so it does not wait for a customer to click. It answers `paddleKey` in the job's response. Paddle does not document what it returns for an expired key, so any refusal of this fixed request counts.
3. **Open, set in Paddle, no code:** a mail for `api_key.expiring` (sent seven days before) and `api_key.expired`.

Not covered: the daily check proves the key is accepted, not that it may create transactions; checkout reports that itself. If the daily job does not run, nothing says so. A wrong webhook secret or client-side token sends no alert.

### Open: no real payment has gone through the new billing code

The code that turns a payment into a plan (PR #45) was tested only against stand-ins for Paddle and the database. On production, the payment window opens and a lookup of a made-up transaction is answered correctly. Not proven: that a paid transaction sets the right plan, that Paddle's webhook arrives and is accepted, and that a renewal or cancellation is followed.

## If the daily job stops running, nothing tells us

Recorded 2026-12-30. Not fixed.

Two jobs run once a day (`vercel.json`): the trial job at 09:00 UTC and the deadline reminders at 07:00 UTC. If Vercel stops starting one, if `CRON_SECRET` no longer matches, or if the job is cut off before it finishes, no mail goes out and no page shows it.

What stops with them: trial warnings and downgrades, deadline reminders, and since 2026-12-30 the daily check of the Paddle key. That check exists so that a dead key is noticed, so its own silence would look like good news.

It is the same shape as the quarterly sync, which failed twice unseen: an alert sent by the job cannot report that the job did not run. Only something outside it can, by noticing that an expected run is missing.

## The public guide gives two different free-plan limits

Recorded 2026-12-30. Left on purpose.

In `public/Legantis-Vodic-za-Korisnike-2026.pdf` the table in section 4 says 5 AI calls a day for the free plan, and the FAQ says 10. The product gives 10. The plan tables wait for the plans to be rewritten.

## The privacy page does not name every company that handles data

Recorded 2026-12-30. Not fixed.

The privacy page (`app/(app)/privacy/page.tsx`, section 5, every language) names OpenAI, Paddle and Supabase. Vercel (hosting) and Resend (email) also handle user data and are missing. The guide names all five.

## The outreach scripts run from a folder that is behind production

Recorded 2026-12-30. Not fixed; updating the folder is a separate job with its own risk.

The outreach and welcome mails are sent from the main `my-app` folder, not from a deployment. On 30 December that folder was 152 commits behind `master` and had one commit of its own. It shares nothing with `master` after 5 December.

**Merging a text fix does not change the mails that go out.** Until the folder is brought up to date, every changed file in `scripts/outreach/` has to be copied there by hand. `send_outreach.py` and `welcome_templates.py` were copied on 30 December, after PR 50. They show there as uncommitted changes, which matters when the folder is updated.

**The user guides have the same problem.** The folder holds three copies, and a change to a guide has to reach all of them:

| Copy in `my-app` | Must match |
|---|---|
| `Legantis-Vodic-za-Korisnike-2026.pdf` (untracked) | `public/` on `master` |
| `public/Legantis-Vodic-za-Korisnike-2026.pdf`, which `/vodic` opens when the app runs from that folder | `public/` on `master` |
| `scripts/outreach/Legantis-Vodic-za-Korisnike-2026.pdf` | `scripts/outreach/` on `master` |

All three matched on 30 December, after PR 53. Older copies remain in `scripts/outreach/Desktop/`, a copy of a desktop folder that git ignores. Nothing serves from it, and it was left alone.

## Slovenian wording waiting for a native reader

Recorded 2026-12-30. Not fixed.

- **First outreach mail** (`scripts/outreach/send_outreach.py`): the offer, the guide text, the link line and the sign-off are in Bosnian, because every jurisdiction shares them. The second mail has the same Bosnian sign-off.
- **Welcome window** (`lib/i18n/messages/sl.ts`, `welcomeModal`): it suggests searching for "otkazni rok". The Slovenian term is "odpovedni rok", which the mails already use.

## Closed: case law inside the downloaded document

Recorded 2026-12-30. Closed the same day; nobody was affected.

PR 52 put the rulings listed under a generated document on an extra last page of its DOCX and PDF, where they could go to the other side by mistake. PR 53 took them out and gave them a file of their own.

PR 52 was merged at 15:58 UTC and PR 53 was live at 16:09 UTC. Checked read-only on production at 16:10 UTC: no document has ever been saved with a case-law list, no document was saved that day, and no AI call was recorded after PR 52 was merged. The last generated document is from 29 November. No warning to users is needed.

**The rule:** the list never goes into the document's DOCX or PDF, not even marked as not part of it. `lib/caseLawAppendix.test.ts` guards this.
