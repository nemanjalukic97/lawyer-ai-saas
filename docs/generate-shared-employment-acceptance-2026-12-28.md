# One employment path for the contract wizard and Generate: criteria

Written and committed on 28 December 2026, BEFORE any code change.

## What changes

1. `/api/ai` decides by contract type, not by the page that sent the request: the content checklist for employment, and
   the search in the governing act for every type that has an anchor.
2. Generate asks for each party once, by role.
3. Generate asks for the contract's duration.

## Revert criterion: the wizard, against master `ecc8b2d`

The wizard works today and shares the route. The comparison is against what it does now, not against what would be
acceptable. **Any difference below means revert, whatever Generate gains.**

- W1. The request the wizard sends is byte-identical: prompts, validation rules, given values, contract type.
- W2. For the same request, the route makes the same calls in the same order with the same bodies: every database query,
  embedding and model call (system prompt, user prompt, limits).
- W3. For the same model replies, the route returns the same status and body (document, check, sources, error details),
  and writes the same log and usage rows. Only times are ignored.
- W4. W2 and W3 hold for the six wizard types in the seven jurisdictions, and for employment also when: a draft misses an
  item and the redraft fixes it; the redraft is no better; the draft invents a value; the first reply is invalid; both
  replies are invalid; the check's reply is unreadable.
- W5. The wizard's existing tests pass. A test may change only where it asserts that a page has to ask for the checklist.

After the deploy: if a wizard contract on production fails, or loses its check, for a reason that is not credits, revert.

## Then Generate, only once W1 to W5 hold

- G1. The same employment facts typed on both pages give the same prompts, the same calls and the same check.
- G2. No request from Generate names a party and also says that party is not given.
- G3. Duration typed reaches the prompt; left empty it is `{{blank}}`.
- G4. Generate shows the check's panel. A document of another type never shows an old panel.
- G5. A request for a typed contract that does not name its type is refused, so a third page cannot skip this unnoticed.
- G6. Power of attorney keeps today's search and prompt.
- G7. A free account can generate an employment contract on Generate, and still cannot use the wizard's feature.

## Cost, accepted in advance

An employment contract on Generate goes from 1 model call to normally 2 (draft, check), and 4 when a redraft is needed;
invalid replies can add one. Free accounts included. It still counts as one against the daily limit. A checked
contract that is slower is preferred to an unchecked one that is faster.

Not provable without OpenAI credit: the text a real model writes. The proof is that it is asked the same thing.

## Results, 28 December 2026 (criteria above unchanged)

Method: master `ecc8b2d` and the branch each ran as a real server with a stand-in database and a stand-in model that
record every request. The stand-in's rows depend on the exact query, so a different search would change the prompt. Master
recorded twice is identical to itself. No OpenAI call was made.

**Wizard first.**

| | Result |
|---|---|
| W1, 91 requests through the shared code | 91 identical |
| W1, the wizard page in the browser, one contract of each of the 6 types | 6 identical (SHA-256) |
| W2, database, embedding and model calls | 91 identical |
| W3, status, reply, error details, log and usage rows | 91 identical |
| W4, 35 other contracts and 8 employment cases in each of 7 jurisdictions | covered by the 91 |
| W5 | pass; the only assertions changed are those that a page has to ask for the checklist |

**Then Generate, in all 7 jurisdictions.**

| | Result |
|---|---|
| G1 | same prompts, same calls and same check as the wizard for the same facts |
| G2, G3 | pass, pinned by tests and read in the browser's own request |
| G4 | panel shown for employment, gone for the sales contract generated after it |
| G5 | 400 |
| G6 | search and route unchanged; **the prompt is not word for word the same**, because its party lines now say principal and agent once instead of Party 1, Party 2 and both again |
| G7 | free account: 200 on Generate, 403 on the wizard's feature |

Model calls for one employment contract on Generate: 1 before, 4 now when a redraft is needed, 2 when it is not.

Also changed by deciding on type: sales, lease, service and NDA on Generate are now searched inside the governing act, as
in the wizard. They get no content check, on either page.

Still owed when there is credit: one real employment contract from Generate.
