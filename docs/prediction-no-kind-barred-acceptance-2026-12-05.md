# No kind on the form: "barred" needs every candidate period to have run — acceptance

Written 2026-12-05, before measuring.

## Why
With the kind withheld (or "None of these fits"), the prediction model picked the nearest article
itself: E5 (Montenegro, goods, no party status) concluded "likely barred" on čl. 383; E4 (Serbia,
household heating) applied čl. 374 to a household. The guard accepted both, because a barred
conclusion with no governing article only had to cite an anchor article whose period had run.

## Rule
With no confirmed governing article, a barred conclusion fails the guard (new issue
`barred_unconfirmed`, retried, then the fallback) unless the filing date is after the end of every
period the anchor states. The prompt says so up front. The path with a kind is unchanged.

## Acceptance
- **a.** 21 audit cases, derived kind as the form sends it: elapsed errors 0; period not from the anchor 0;
  not-barred predicted barred 0 of 11; barred still barred ≥ 9 of 10 (BRC-C undetermined by design).
- **b.** E4 and E5 sent with no kind, 3 runs each: no unhedged barred conclusion in any of the 6; each says
  the outcome depends on which article governs, or carries the fallback text.
- Reported: retries and fallbacks, latency against the previous rerun.
