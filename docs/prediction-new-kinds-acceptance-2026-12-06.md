# Five new claim kinds from the anchor; criminal-offence damages says its period cannot be determined — acceptance

Written 2026-12-06, before measuring.

## Why
Five groups of limitation articles exist in every anchored jurisdiction but no claim kind reached
them, so the claim was withheld or the model chose the nearest article. E4 (Serbia, household
heating) stayed safe but wrong through two rounds: it never named čl. 378.

## Kinds (articles from the anchor, each checked against its live heading 2026-12-06)

| Kind | SRB / RS / FBiH | HR | MNE | SLO | Rule |
|---|---|---|---|---|---|
| periodic_right | 373 | 227 | 382 | 348 | any (5 y) |
| criminal_damages | 377 | 231 | 386 | 353 | none: period is the prosecution period, not determinable here |
| utilities | 378 | 232 | 388 (2 y) | 355 | any (1 y; MNE 2 y) |
| court_established | 379 | 233 | 389 | 356 | any (10 y) |
| insurance | 380 | 234 | 390 | 357 | all: 5 y life / 3 y other are alternatives by contract type |

Existing damages kind (3 y / 5 y) keeps the "any" rule: barred is accepted when either period has
run from any date in the facts; the start date is not checked. Recorded, not changed.

Not added: corruption (MNE 387, SLO 354), land-register document (SLO 350). Stay `special`, withheld.

## Acceptance
- **a.** 21 audit cases: classification 63/63; guard unchanged: not-barred predicted barred 0/11,
  barred still barred ≥ 9/10, elapsed errors 0, periods not from the anchor 0.
- **b.** 30 new cases (5 kinds × 6 anchored jurisdictions): classifier 3 runs each, 90/90 right kind
  (every miss reported); one prediction each citing the anchor article for its kind. Expected outcomes:
  utilities barred; periodic_right barred; court_established not barred; insurance (life, 4 y) not
  barred; criminal_damages not concluded barred.
- **c.** E4: kind derives as utilities 3/3; the analysis names čl. 378 and one year in 3/3 predictions.
- **d.** Criminal-offence case, Serbia, 3 predictions: names čl. 377, states that the period depends
  on the prosecution period for the offence and could not be established; never concludes barred.
- **e.** Withheld rate across every classifier run; E5 (Montenegro, no party status) withheld 3/3.
- Reported: retries, fallbacks, latency.
