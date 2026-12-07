# Invocation, waiver, per-delivery running — acceptance

Written 2026-12-07, before any code change or measurement.

## Why
The reading of the six obligations acts on 2026-12-06 (stored article text, live database) found four things the program says wrongly:
1. **It asserts a bar the court applies only on the debtor's plea.** Serbia/RS/FBiH 360(3), Croatia 214(3), Montenegro 369(3) and Slovenia 335(3) say the court does not take limitation into account unless the debtor invokes it. The fallback's established-barred sentence states the bar outright. Its exceptions name interruption and suspension, but not the waiver: a written acknowledgement or a security given after expiry (366 / 220 / 375 / 341).
2. **Commercial claims run per delivery.** 374(2) / 228(2) / 383(2) / 349(2) say the period runs separately for each delivery of goods, work or service. The guard lets a whole claim be called barred on one date.
3. **Wording.**
   - Damages: the 5 years run from when the damage arose, not from the event. The only "event" wording the program writes is the generic missing-date note.
   - Slovenian utilities (355(2)) run from the end of the year the claim fell due. The program counts them from the date itself.
   - Croatia 227 omits "after which the debtor made no payments". The program writes no text on it; the article sentence reaches the model verbatim.
4. **A comment** gives FBiH's suspension and interruption sections as 384/389. The stored headings open at 381/387. No program text uses those numbers.

## Decisions (user, 2026-12-07)
- **Croatia:** a sale of goods or services where a party is a natural person → the claim kind is withheld. 228's text names no party limit, and whether it reaches consumers goes on the lawyer list.
- **Serbia, RS, FBiH, Montenegro:** the commercial article covers legal persons ("pravnih lica") → when a party is a sole trader, the claim kind is withheld.
- **Slovenia:** unchanged. OZ 13 defines commercial contracts as those between business entities, sole traders included.

## Rule
- **The defence must appear or be conditioned.** A barred conclusion stands as a fact only if the case facts state that the defendant has raised the limitation defence. Otherwise it must be conditioned on the defendant invoking it. The program's own sentence follows the same rule.
- **The exceptions are named in the jurisdiction's own terms.** The program's sentence names interruption, suspension and waiver, read from the stored headings, with their article numbers.
- **Commercial needs a single delivery.** A commercial claim is established as barred only when the facts show a single delivery or a single invoice. Otherwise the outcome is undetermined, and the missing item is the due date of each delivery.

## Acceptance
- **a.** No answer asserts that a claim is barred without either the defence being raised in the facts or the statement being conditioned on it. Checked with the new checker over all predictions, and by hand on the 6 no-defence probes.
- **b.** The program's clause names interruption, suspension and waiver in each jurisdiction's own terms. Checked deterministically: 6 jurisdictions × defence raised / not raised.
- **c.** A commercial claim with more than one delivery is not concluded barred on one date: 0/6 multi-delivery probes. Single-delivery claims can still be: audit HRV-C, RS-C and SLO-C remain barred.
- **d.** No worse than 2026-12-06:
  - boundary D/E barred 0/36;
  - A/C barred 12/12;
  - audit not-barred predicted barred 0/11, barred still barred ≥ 9/10.

  Retries and fallbacks are reported against the last run. The stored accepted answers of the 2026-12-06 runs go back through the new checker for free, and every newly flagged one is listed.
- **e.** What the user sees for one established-barred case per jurisdiction, pasted.

Predictions planned:
- 54 boundary (bodies unchanged);
- 21 audit (kind sent);
- 6 no-defence probes;
- 6 multi-delivery commercial probes;
- **87 in all.**

Claim-kind derivation calls (not predictions): 10.

## Recorded, not in this task
- **Insurance 380(2), (4), (6)** (and the counterparts in each act): the start from the date of knowledge; in liability insurance, from the suit against the insured or the payment; subrogation, from the start of the insured's own claim. Each needs a date field.
- **Periodic claims run per instalment** (372/226/381/347), as commercial does per delivery.
- **The FBiH heading spill** into the previous article's row: welded-tail work.
- **Asking the user** for due dates, knowledge dates and interruption facts: the next decision.
