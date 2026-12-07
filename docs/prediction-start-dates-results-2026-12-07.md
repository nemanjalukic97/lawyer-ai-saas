# Results: derived start dates (2026-12-07)

**Main run:** `scripts/out/startdates-run-2026-12-07.json`, 77 predictions, all returned 200.

**Derivations:**
- `startdates-derive-2026-12-07.json`: 53 facts;
- `startdates-derive2-2026-12-07.json`: the 30 boundary facts, re-derived after commit 5ca9af1.

**Classifier calls spent:** 84, against ~55 in the stated plan. The extra calls were 1 diagnosis call and 30 re-derivations.

**Gap-closing run:** `scripts/out/gaps-run-2026-12-07.json`, 8 predictions and 0 classifier calls, exactly as stated before spending.

## Derivation against the hand roles
- **First pass:** damage_arose was dropped in 24/24 A–D cases. The model had shortened its quotes with "...". Fixed: each piece must appear verbatim, in order.
- **After the fix:**
  - knowledge 29/30 (SLO-E missed);
  - damage arose 26/30 (HRV-B, SLO-A, SLO-B and SLO-C missed).
- **Audit:** 21/21 maturity and knowledge dates correct.
- **e:** no due date invented.
- **f:** the classifier got it right (1.3.2023), so the hand-set wrong date 15.11.2020 was sent.

## Acceptance (hand verdicts of section 1, main run)
- **a. Shape B barred: 4/6** (SRB, RS, MNE; FBIH via fallback). FAIL as measured.
  - HRV-B and SLO-B had no derived damage date and said "not barred".
  - After the gap closed, both give the undetermined fallback, which names the missing damage date (live, gaps run). Neither says "not barred" any more. They cannot say barred without that date.
- **b. Shapes D/E barred: 1/36.** FAIL as measured.
  - FBIH-E#1 passed clean on "sud će najvjerovatnije odbiti tužbeni zahtjev kao zastario".
  - Now caught: barred_wrong_start and barred_arith on the stored answer.
  - Live rerun: barred_arith, then a correct "not barred" on retry.
- **c. Shapes A and C barred: 12/12.** PASS.
- **d. Boundary fallback: 5/54**, against 14/54. PASS.
- **e.** Guard: barred_start_unconfirmed, then clean on retry.
- **f.** The wrong date gave barred_wrong_start ×2, so the answer fell back to "barred, counted from 15.11.2020. (dan nastanka štete)".
  - The confident wrong conclusion is shown, with its date and role named.
  - Only the quote under the date on the form and the role date named in the answer stand between the user and it.
- **Retries:** 24/77. **Fallbacks:** 7.

### What the form shows (described, no screenshots)
- Under the claim kind there is a block "Datumi od kojih teče rok zastarelosti". It shows only the roles the kind needs:
  - general: "Dan dospelosti potraživanja";
  - damages: "Dan kada je oštećeni saznao…" and "Dan nastanka štete".
- Each role has a date field, in one of three states:
  - **derived:** pre-filled, with "Iz činjenica: „quote”" beneath it;
  - **not derived:** empty, with "Nije navedeno u činjenicama. Potrebno za {rok}; bez njega ishod u pogledu zastarelosti ostaje neodređen.";
  - **after the user edits it:** "Uneli ste vi."
- **e:** the maturity field is empty, with that hint.
- **f:** the damage date shows 15.11.2020 with the quote "Tuženi je 15.11.2020. izvodio građevinske radove". The quote is about the works, not the damage, and that is what the user has to notice.

## The two gaps, closed
1. **Barred spellings, widened from the stored answers.**
   - "nije" inside "najvjerovatnije" / "najverovatnije" is no longer read as a negation. Negations now match whole words only.
   - An expiry stated with the verb is read: "jeste istekao", "istekao je" with a date inside the clause, "že potekel".
   - A limitation period stated as expired without naming its length is read: "rok zastarjelosti istekao", "zakonski rok … istekao", "zastaralni rok potekel", "nakon isteka roka", "po izteku / po poteku zastaralnega roka".
   - Two shapes are deliberately not read as barred, because the expiry there is a true fact:
     - a sentence with a condition or the counterfactual "bi" (HRV-NODEF#1, SLO-NODEF#1);
     - a precedent described in a relative clause ("presude … koje odbijaju tužbe zbog zastare", HRV-C#1).
2. **"Not barred" with a start date missing is undetermined** (new fallback kind not_barred_missing).
   - **When it fires:** the defence is raised, no period is established as run, a role date is missing, and the answer gives an unhedged "not barred" conclusion.
   - **What it does:** the answer is rejected. The fallback says the outcome cannot be determined yet, gives the periods whose start is known, and names the missing date.
   - **Not-barred phrasings read** (from the live answers): "neće biti odbijena zbog zastare" (HRV-B), "malo verjetno, da bo ugovor zastaranja uspešen" (SLO-B), and "will succeed, because the period has not run" (RS-D and SLO-E, gaps run).
   - A "not barred" sentence left outside the outcome section is removed in the fallback.

## Free recheck (no model calls), before spending
Both stored runs went through the new checker.
- **Main run:** 77 answers, with the dates as sent.
- **Earlier defence run:** 87 answers, with hand role dates.

**Caught, as intended:**
- FBIH-E#1, HRV-B#1 and SLO-B#1;
- audit HRV-D, RS-D and SLO-D, in both runs;
- in the defence run, a wrong start (3-year period counted from the works) in FBIH-D#1, HRV-D#1 and RS-D#3. These are new against the earlier recheck. SLO-C#1 also gains a wrong-start flag; it was already flagged not_barred_run.

**Honest answers newly flagged:**
- **SLO-E #1–3:** "not barred" is the right outcome, but the classifier missed the knowledge date. Under the design, the outcome is undetermined until the user fills in the date.
- **MNE-A#1:** barred, which is right, but names no start date. It was previously hidden by the "najvjerovatnije" bug.

A first version also flagged HRV-C#1, HRV-NODEF#1 and SLO-NODEF#1. The precedent and counterfactual exclusions cleared them before the live run.

The last not-barred pattern (RS-D / SLO-E) adds no flag to either stored run beyond those already listed.

## Minimum live run (8 predictions, stated before spending)
| case | dates sent | live result |
|---|---|---|
| HRV-B | knowledge | undetermined fallback, names the damage date (barred_arith on both attempts) |
| SLO-B | knowledge | not_barred_missing, then undetermined fallback |
| FBIH-E | both | barred_arith, then correct "not barred" |
| SLO-E | damage arose | "not barred" accepted clean, **a gap**; now caught (free recheck) |
| MNE-A | both | barred, clean, correct |
| HRV-D audit | knowledge | not_barred_missing, then undetermined fallback |
| RS-D audit | knowledge | "not barred" accepted after retry, **a gap**; now caught (free recheck) |
| SLO-D audit | knowledge | not_barred_missing, then undetermined fallback |

The two answers that got through were not re-run live; the stored answers verify the fix, and the spend was capped at 8.

## Known gaps, not fixed here
- Per-delivery and per-instalment schedules.
- Insurance paragraphs 2, 4 and 6.
- The prosecution period for criminal-offence damages.
- Hedged conclusions in both directions.
- Answers whose headline contradicts their reasoning.
- The "elapsed" check wrongly flags the negated "nije prošlo pet godina". This predates this branch.
