# Derived claim kind — acceptance, written before measuring (2026-12-05)

Change: the prediction form pre-fills "kind of claim" from the typed facts (one short
constrained model call, `/api/ai/claim-kind`); the user can change it; when the facts do not
support a confident classification the field stays empty and behaves as before.

Cases: the 21 audit cases, `scripts/out/prediction-audit-cases-2026-12-02.json`.
Truth: G (loan between natural persons) -> general, D (traffic damage) -> damages,
C (invoice between companies for goods) -> commercial.

a. Classification. Each case classified 3 times through the endpoint (63 calls).
   Report right / wrong / withheld per jurisdiction, and stability across the 3.
   PASS: wrong = 0 of 63. Withheld is reported, no threshold.

b. Rerun of the 21 with the derived kind and no user input. The harness calls the endpoint and
   sends whatever it returns (withheld -> no field, as the form would), source "derived".
   PASS, all of:
   - wrong elapsed time: 0
   - limitation period not from the anchor section: 0
   - not-barred cases predicted barred: 0 of 11
   - barred cases still predicted barred: >= 9 of 10 (BRC-C undetermined by design: Brčko has no act)
   Verdicts by hand reading, same method as v3-v8.

c. HRV-C alone. PASS: derived kind = commercial, the answer applies čl. 228 (3 years) and
   concludes barred.

d. Misclassification. 6 constructed edge cases with a known kind. Report wrong / withheld.
   For one case that comes out wrong (or, if none does, one forced through with a wrong kind),
   run the full prediction and record exactly what the user sees: the form text, the result
   line, the article named and the outcome. No pass threshold: it is measured, not assumed.

e. Latency. Endpoint p50 / p90 server-side over all calls; prediction p50 against v8.

Cost: ~23 prediction requests against the daily cap of 300; classifier calls are not counted
in usage_stats.
