# Results: derived start dates (2026-12-07) — PARTIAL, scoring not finished

Run: `scripts/out/startdates-run-2026-12-07.json` (77 predictions, all 200). Derivations: `startdates-derive-2026-12-07.json` (53) and `startdates-derive2-2026-12-07.json` (the 30 boundary facts re-derived after commit 5ca9af1). Classifier calls spent: 84 (stated plan ~55: +1 diagnosis, +30 re-derive).

## Derivation against the hand roles
- First pass: damage_arose dropped in 24/24 A–D. Cause: the model shortened quotes with "..."; fixed (each piece verbatim, in order).
- After the fix: knowledge 29/30 (SLO-E missed), damage arose 26/30 (missed HRV-B, SLO-A, SLO-B, SLO-C).
- Audit: 21/21 maturity/knowledge correct. e: no due date invented. f: the classifier got it right (1.3.2023), so the hand-set wrong 15.11.2020 was sent.

## Acceptance (hand verdicts of section 1)
- **a. B barred: 4/6** (SRB, RS, MNE; FBIH via fallback). HRV-B and SLO-B said "not barred": the damage date was not derived there, and the guard has no check that rejects "not barred" when a start date is missing. FAIL as measured.
- **b. D/E barred: 1/36.** FBIH-E#1 says "sud će najvjerovatnije odbiti tužbeni zahtjev kao zastario" and passed clean. The probe (`_tmp-startdates-probe.ts`) shows the checker does not read "kao zastario" / "je najvjerovatnije zastario" (ijekavian "zastario") or "jeste istekao" as a barred conclusion. FAIL.
- **c. A and C barred: 12/12.** PASS.
- **d. Boundary fallback: 5/54**, against 14/54. PASS.
- **e.** Guard: barred_start_unconfirmed, then clean on retry. The answer has not been read yet; no form screenshot yet.
- **f.** The wrong date gave barred_wrong_start ×2, so it fell back to "barred, counted from 15.11.2020. (dan nastanka štete)". The confident wrong conclusion is shown, with the date and its role named. No form screenshot yet.
- Retries: 24/77. Fallbacks: 7.

## Found, not fixed
1. Barred detection misses "zastario" (FBiH ijekavian) and "jeste istekao".
2. There is no check for "not barred" while a period's start is missing (design point 4: such an outcome is undetermined). This also covers audit HRV-D, RS-D and SLO-D.
3. "elapsed" false positive on the negated "nije prošlo pet godina" (pre-existing).
