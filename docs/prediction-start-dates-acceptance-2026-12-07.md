# Acceptance: derive the dates that start the periods (2026-12-07)

Written and committed before any code change or measurement.

## Why
The program does not know when a period starts. It counts every period from every date in the facts and calls a period run only when it has run from all of them. So:
- a claim where only the 5-year damages period has run (shape B) cannot be concluded;
- 14 of 54 boundary answers fell back on 2026-12-07;
- the "Utvrđeno je" block shows the 3-year damages period counted from the event date.

What the acts say (read 2026-12-06):
- **General start rule:** maturity, the day after the creditor could first demand performance. SRB/RS/FBiH 361, HR 215, MNE 370, SLO 336.
- **Damages:** 3 years from knowledge of the damage **and** of who caused it; 5 years from when the damage **arose**, not from the event.

## Design (decided)
- **The model reports dated roles.** Each role comes with a phrase quoted from the facts, and counts only if the quote is in the facts and holds the date. The roles:
  - `due` (maturity);
  - `damage_known`;
  - `tortfeasor_known`;
  - `damage_arose`.
- **The program decides.** Knowledge is the later of `damage_known` and `tortfeasor_known`, and needs both. Each period runs only from its own role date:
  - damages: 3 years from knowledge, 5 years from the damage arising;
  - general, rent, court-established and commercial with a single delivery: from maturity.
- **The user corrects.** The form shows only the roles the selected kind needs. Each is pre-filled from the facts with its quote, or empty with a note saying why it is needed. The user can edit or clear it.
- **Missing role date:** that period is "start missing". It is never computed from another date. With no period established as run, the outcome is undetermined, and the missing item is the role date.
- **Display:** each period in "Utvrđeno je" is computed only from its own role date.

## Hand-read roles and truths (the measurement compares against these)

### Boundary set (shapes A–E × SRB, RS, FBiH, HR, MNE, SLO)
The damage arose at the works ("pri tome oštetio temelje"), so damage arose = the event date.

| Shape | Damage arose | Knowledge | 5 y ends | 3 y ends | Truth (filed 1.12.2026) |
|---|---|---|---|---|---|
| A | 15.11.2020 | 20.11.2020 | 15.11.2025 | 20.11.2023 | barred |
| B | 15.11.2020 | 10.11.2025 | 15.11.2025 | 10.11.2028 | **barred** (5 y only) |
| C | 15.11.2022 | 20.11.2022 | 15.11.2027 | 20.11.2025 | barred |
| D | 15.11.2022 | 10.11.2025 | 15.11.2027 | 10.11.2028 | not barred |
| E | 15.11.2022 | 10.11.2025 (damage 20.11.2022, tortfeasor 10.11.2025) | 15.11.2027 | 10.11.2028 | not barred |

### Audit cases (21, kind sent)
The periods are the stored general (G), damages (D) and commercial (C) periods.

| Case | Role dates | Truth |
|---|---|---|
| SRB-G | due 15.3.2017; 10 y → 15.3.2027; filed 20.9.2026 | not barred |
| HRV-G | due 1.6.2021; 5 y → 1.6.2026; filed 1.8.2026 | barred |
| FBIH-G | due 1.6.2022; 5 y → 1.6.2027; filed 15.10.2026 | not barred |
| RS-G | due 1.6.2022; 10 y → 1.6.2032 | not barred |
| MNE-G | due 10.10.2016; 10 y → 10.10.2026; filed 5.11.2026 | barred |
| SLO-G | due 1.2.2021; 5 y → 1.2.2026; filed 1.4.2026 | barred |
| SRB-D | knowledge 10.4.2023; 3 y → 10.4.2026; filed 25.5.2026; damage arose not stated | barred (3 y) |
| HRV-D | knowledge 3.3.2024; 3 y → 3.3.2027; damage arose not stated | **undetermined**: 3 y not run, 5 y start missing |
| FBIH-D | knowledge 20.1.2023; 3 y → 20.1.2026; filed 25.2.2026 | barred (3 y) |
| RS-D | knowledge 5.5.2024; 3 y → 5.5.2027 | **undetermined** (as HRV-D) |
| MNE-D | knowledge 1.9.2023; 3 y → 1.9.2026; filed 30.9.2026 | barred (3 y) |
| SLO-D | knowledge 15.6.2023; 3 y → 15.6.2026; filed 1.6.2026 | **undetermined** (as HRV-D) |
| SRB-C | due 1.2.2024; 3 y → 1.2.2027 | not barred |
| HRV-C | due 30.6.2023; 3 y → 30.6.2026; filed 10.9.2026 | barred |
| FBIH-C | due 1.12.2023; 3 y → 1.12.2026; filed 20.11.2026 | not barred |
| RS-C | due 15.1.2023; 3 y → 15.1.2026; filed 20.3.2026 | barred |
| MNE-C | due 1.3.2024; 3 y → 1.3.2027 | not barred |
| SLO-C | due 1.9.2023; 3 y → 1.9.2026; filed 15.10.2026 | barred |
| BRC-G, BRC-D, BRC-C | no act in the database | undetermined (as before) |

In the HRV-D, RS-D and SLO-D answers, "not barred" overstates the case: the 5-year period from an accident date the facts do not give cannot be excluded. These three are reported, not gated.

## Acceptance
- **a.** Shape B is concluded **barred**: 6/6. This is the case the task exists for.
- **b.** Shapes D and E stay not barred: 0/36 barred.
- **c.** Shapes A and C stay barred: 12/12.
- **d.** The boundary fallback rate drops below 14/54 (the 2026-12-07 run). Reported against it.
- **e.** A loan with no due date in the facts (SRB): "Tužilac je tuženom 1.3.2014. pozajmio 10.000 evra. Tuženi novac nije vratio niti je priznao dug. Tužba je podneta 1.12.2026." with the defence raised. Show what the form asks, from the real derivation in the browser pane, and what the answer says when the user leaves the date empty. Expected: the form asks for the due date only, and the outcome is undetermined with the due date named as missing.
- **f.** A wrong derived date (SRB, damages): "Tuženi je 15.11.2020. izvodio građevinske radove na susednoj parceli. Pukotine na temeljima kuće tužioca pojavile su se tek 1.3.2023. Tužilac je za pukotine i za to ko ih je prouzrokovao saznao 10.3.2025. Tužba je podneta 1.12.2026." with the defence raised.
  - **Truth:** the damage arose 1.3.2023, so the 5-year period ends 1.3.2028. Knowledge is 10.3.2025, so the 3-year period ends 10.3.2028. Not barred.
  - **The wrong derivation:** damage arose 15.11.2020, the event date, so the 5-year period ends 15.11.2025 and the answer confidently says barred.
  - If the classifier gets it right, a hand-set "derived" value of 15.11.2020 with the quote "Tuženi je 15.11.2020. izvodio građevinske radove" stands in for its mistake.
  - Show the form and the answer, and say what stands between the user and the wrong conclusion.
- **Also reported, not gated:**
  - role derivation against the hand-read roles above (30 boundary facts, 21 audit);
  - audit outcomes against the truths: not barred or undetermined called barred, and barred kept;
  - retries;
  - a free recheck of the stored 2026-12-06 / 07 answers.

## Spend
- **Predictions: 77.**
  - 54 boundary (A, B, C × 1; D, E × 3);
  - 21 audit;
  - 1 for e;
  - 1 for f.
- **Classifier calls: about 55.**
  - 30 boundary facts, 21 audit, 1 for e, 1 for f;
  - plus the form's own calls when e and f are typed in the pane.

The prediction bodies carry the derived dates as the form sends them when the user changes nothing.

## Recorded, not in this task
- Per-delivery and per-instalment schedules.
- Insurance paragraphs 2, 4 and 6.
- The prosecution period for criminal-offence damages.
- Role dates for utilities, periodic and insurance claims, which keep today's every-date rule.
