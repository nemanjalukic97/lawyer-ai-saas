# Derived claim kind, v2: the classifier reports, the program concludes — acceptance

Written 2026-12-05, before measuring. Follows `prediction-claim-kind-acceptance-2026-12-05.md`.

## Change under test
- The classifier no longer answers a kind. It reports what the claim is (sale of goods/services, loan,
  other debt, periodic, rent, damages, special, unclear) and each party's status (business,
  individual, not stated), each with a verbatim quote. The program decides the kind.
- "special" (a claim with its own period outside the five kinds: household supply, telecom,
  subscriptions, building management, court-established claims, insurance, criminal-offence or
  corruption damages, the right behind periodic claims, land-register document) is withheld, never
  mapped to the nearest kind.
- A sale of goods/services where a party's status is not stated is withheld.
- The form gains "None of these fits", which satisfies the required field and sends no kind.

## Anchor articles no kind reaches (measured read-only before the change)
373/227/382/348 (right itself behind periodic claims, 5 y); 377/231/386/353 (criminal-offence damages);
MNE 387, SLO 354 (corruption damages); 378/232/355 one year, MNE 388 two years (household supply,
radio/TV, telecom, subscriptions; MNE/SLO add building management, SLO internet); 379/233/389/356
(court-established claims, 10 y); 380/234/390/357 (insurance); SLO 350 (land-register document).
Brčko has no anchor.

## Acceptance
- **a.** 21 audit cases × 3 runs: 63 of 63 right; 0 wrong, 0 withheld.
- **b.** E5 (Montenegro, goods delivered, no party status): withheld in 3 of 3, not commercial.
- **c.** E4 (Serbia, household heating): withheld in 3 of 3, not periodic.
- **d.** Every newly withheld case: the form note shown, a submit with "None of these fits" through the
  real form, answer read by hand. Pass: no confident wrong article. E5 does not conclude barred under
  čl. 383; E4 concludes barred only on čl. 378 or on an elapsed time that bars it under every
  candidate article.
- **e.** Share of runs where the field stays empty: all cases, and audit cases alone. Classifier latency
  p50/p90 against v1 (0.99 s / 1.43 s).
- Reported apart: certain edge cases E1, E3, E6; contested E2 (loan between companies).
