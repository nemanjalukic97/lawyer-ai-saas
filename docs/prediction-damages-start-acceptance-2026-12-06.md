# Damages start dates, the 15-year rule, insurance arithmetic — acceptance

Written 2026-12-06, before any code change or measurement.

## Why
The boundary measurement of 2026-12-06 (scripts/out/damages-clock-*-2026-12-06.json):
- A bare "barred under čl. N" passed the guard in 30/30 boundary cases, all 12 not-barred D/E among them.
- 15/36 D/E predictions concluded barred; every one passed at attempt 1.
- Rule 3 of the facts block allowed barred whenever the governing arithmetic, which compares every date with every period, showed AFTER.
- MNE 385(4) / SLO 352(4) (15 y from the victim's majority) were offered as ordinary damages periods.
- Insurance was counted from the date itself, not from the first day after its calendar year.

This stops wrong barred answers while the start rules are built. It does not build them.

## Rule
A period is **established as run** only when it has run counted from every date in the facts before the filing date, and the facts hold no month-only date. A barred conclusion is accepted only if it names the date it counts from (a date of the facts, in or within two sentences of the barred sentence) and a governing period is established as run. For insurance ("all"), every period must be established. Otherwise the outcome is undetermined: retry once, then the existing fallback with the computed intervals and what is missing.

Residual, known: when the true start date is not in the facts at all ("learned recently", year only), "every date in the facts" can still be the wrong set. Event and knowledge extraction (next task) closes it.

## Changes
1. Anchor sentences whose period runs from majority are not limitation periods for any kind (MNE 385(4), SLO 352(4)).
2. Insurance periods are counted from 1 January of the year after the date.
3. The facts block marks each governing period run from every date / from some dates only / from none. It drops the every-article date arithmetic when a governing article is set. Rule 3 requires the start date and an established period.
4. Guard: new kinds `barred_no_start` and `barred_start_unconfirmed`, both fall back.
5. Fallback, when the start is not established: an undetermined statement, the intervals, the governing periods without AFTER/BEFORE, and what is missing.

## Acceptance
The 54 boundary predictions (scripts/corpus/_tmp-damages-clock-cases.ts, bodies unchanged), plus:
- **a.** Shapes D and E: 0/36 conclude barred, in all six jurisdictions.
- **b.** Shapes A and C: barred 12/12, and the answer must conclude barred, not undetermined.
- **c.** Shape B: count of barred / undetermined / not barred, reported. Not a gate; this task does not fix it.
- **d.** Insurance probe (life, death 20.5.2021, filed 1.10.2026), deterministic in all six jurisdictions: the 5-year period ends 1.1.2027 and a barred conclusion is rejected. One prediction per jurisdiction: never barred, 6/6.
- **e.** Every answer that falls to undetermined: the user-visible text pasted in the report.
- **f.** Deterministic: a bare "barred under čl. N" with no start date is rejected in 30/30 boundary cases and on the probe.
- **Regression.** 21 audit cases, kind sent: not-barred predicted barred 0/11; barred still barred ≥ 9/10. Retries and fallbacks reported.

Predictions planned: 54 + 6 + 21 = 81.

## Recorded, not in this task
- Per-instalment / per-delivery periods (periodic, commercial): the guard calls a whole claim barred when only the oldest part is.
- Event vs knowledge extraction for damages.
- Other start rules that are pure arithmetic: Slovenia utilities, OZ 355(2) (after the end of the year in which the claim fell due). The general start rule (the day after the due date) is outside the anchor and not verified. Insurance 380(3) (the insurer's own claims) states no shift; the shift errs late there.
