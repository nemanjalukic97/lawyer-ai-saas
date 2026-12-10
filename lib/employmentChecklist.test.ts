/**
 * Employment content checklist: the program's decision, the quote check, the validator exemption and
 * the draft-report-redraft wrapper, with a stubbed model.
 * Run: npx tsx --test lib/employmentChecklist.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { CONTRACT_ANCHORS } from "./contractAnchor"
import { validateContractDocument, type ContractDocument } from "./contractDocument"
import { generateEmploymentWithChecklist, prepareContractRequest, type ContractGenerationInput } from "./contractGeneration"
import {
  buildChecklistPromptBlock,
  CHECKLIST_REPORT_SYSTEM_PROMPT,
  decideChecklist,
  draftText,
  EMPLOYMENT_CHECKLISTS,
  employmentChecklist,
  quoteInText,
} from "./employmentChecklist"
import { foldForQuote } from "./claimKindDerivation"

const SR = EMPLOYMENT_CHECKLISTS.serbia

function doc(bodies: string[]): ContractDocument {
  return {
    documentNumber: null,
    place: "Beograd",
    date: "9.12.2026.",
    legalBasis: null,
    title: "UGOVOR O RADU",
    parties: [
      { role: "poslodavac", name: "Alfa d.o.o.", address: "Beograd, Knez Mihailova 1" },
      { role: "zaposleni", name: "Petar Petrović", address: "{{blank}}" },
    ],
    recital: null,
    articles: bodies.map((body, i) => ({ number: i + 1, rubrika: `Odredba ${i + 1}`, body })),
    signatories: [{ role: "Poslodavac", name: "Alfa d.o.o." }],
    closing: null,
  }
}

const stated = (id: string, quote: string) => ({ id, status: "stated", quote, reference: null })

test("every jurisdiction has a checklist whose act is the anchor's employment act", () => {
  for (const [j, c] of Object.entries(EMPLOYMENT_CHECKLISTS)) {
    const anchorAct = CONTRACT_ANCHORS[j]?.employment?.ranges[0]?.law
    assert.equal(c.act, anchorAct, j)
    assert.ok(c.items.length >= 9, j)
    assert.equal(new Set(c.items.map((i) => i.id)).size, c.items.length, `${j} ids unique`)
    if (!c.cure) assert.ok(c.items.every((i) => !i.curable), `${j}: no cure, no curable item`)
  }
  assert.equal(EMPLOYMENT_CHECKLISTS.bih_brcko.cure, null)
  assert.equal(EMPLOYMENT_CHECKLISTS.montenegro.cure, null)
  assert.ok(!EMPLOYMENT_CHECKLISTS.montenegro.items.some((i) => i.id === "me31.11"), "ME item 11 is not invented")
  assert.deepEqual(SR.items.filter((i) => i.curable).map((i) => i.id), ["sr33.11", "sr33.12", "sr33.13"])
  assert.equal(EMPLOYMENT_CHECKLISTS.bih_fbih.cure?.mustName, "article")
  assert.equal(EMPLOYMENT_CHECKLISTS.bih_rs.cure?.mustName, "article")
  assert.equal(employmentChecklist("nowhere"), null)
  assert.equal(employmentChecklist("__proto__"), null)
})

test("a quote that is only part of a word does not count", () => {
  const folded = foldForQuote("To je najvjerovatnije tačno. Zaposleni radi puno radno vreme.")
  assert.equal(quoteInText("nije tačno", folded), false)
  assert.equal(quoteInText("vjerovatnije tačno", folded), false)
  assert.equal(quoteInText("najvjerovatnije tačno", folded), true)
  assert.equal(quoteInText("puno radno vreme", folded), true)
  assert.equal(quoteInText("radno", folded), false, "one word is not a quote")
  assert.equal(quoteInText("“Puno  RADNO vreme.”", folded), true, "folded for case, quotes, spacing")
  assert.equal(quoteInText("Zaposleni radi … radno vreme", folded), true, "an ellipsis splits the quote")
  assert.equal(quoteInText("Zaposleni radi … skraćeno vreme", folded), false)
  assert.equal(quoteInText(42, folded), false)
})

test("a quote that is not in the draft makes the item missing, whatever the status", () => {
  const d = doc(["Zaposleni zasniva radni odnos na neodređeno vreme."])
  const r = decideChecklist({ items: [stated("sr33.5", "Mesto rada je Beograd.")] }, SR, d)
  assert.equal(r.items.find((i) => i.id === "sr33.5")?.outcome, "missing")
  assert.equal(r.items.find((i) => i.id === "sr33.6")?.outcome, "missing", "not reported → missing")
})

test("a grounded item is stated, or blank only where the quote holds {{blank}}, whatever the model labels it", () => {
  const d = doc([
    "Mesto rada je Beograd, Knez Mihailova 1.",
    "Stručna sprema zaposlenog: {{blank}}.",
    "Zaposleni počinje sa radom {{date:startDate}}.",
    "Osnovna bruto zarada iznosi {{amount:grossSalary}}.",
  ])
  const r = decideChecklist(
    {
      items: [
        stated("sr33.5", "Mesto rada je Beograd, Knez Mihailova 1."),
        { id: "sr33.3", status: "blank", quote: "Stručna sprema zaposlenog: {{blank}}" },
        { id: "sr33.1", status: "blank", quote: "Mesto rada je Beograd" },
        { id: "sr33.8", status: "blank", quote: "Zaposleni počinje sa radom {{date:startDate}}." },
        { id: "sr33.10", status: "blank", quote: "Osnovna bruto zarada iznosi {{amount:grossSalary}}." },
      ],
    },
    SR,
    d,
  )
  const o = (id: string) => r.items.find((i) => i.id === id)?.outcome
  assert.equal(o("sr33.5"), "stated")
  assert.equal(o("sr33.3"), "blank")
  assert.equal(o("sr33.1"), "stated", "the program, not the model's label, decides stated or blank")
  assert.equal(o("sr33.8"), "stated", "a date placeholder is the user's value, not a blank (seen live: FBiH, Brčko, RS, SI)")
  assert.equal(o("sr33.10"), "stated", "an amount placeholder is the user's value (seen live: SR, SI)")
})

test("Serbia: a reference cures 11–13 when the act is named, never 1–10, never a generic reference", () => {
  const ref = "Rokovi za isplatu zarade utvrđeni su Pravilnikom o radu poslodavca."
  const d = doc([ref, "Zarada se utvrđuje u skladu sa zakonom."])
  const r = decideChecklist(
    {
      items: [
        { id: "sr33.12", status: "by_reference", quote: ref, reference: { kind: "employer_act", names: "act" } },
        { id: "sr33.3", status: "by_reference", quote: ref, reference: { kind: "employer_act", names: "act" } },
        { id: "sr33.11", status: "by_reference", quote: "Zarada se utvrđuje u skladu sa zakonom.", reference: { kind: "law", names: "none" } },
      ],
    },
    SR,
    d,
  )
  const o = (id: string) => r.items.find((i) => i.id === id)?.outcome
  assert.equal(o("sr33.12"), "by_reference")
  assert.equal(o("sr33.3"), "missing")
  assert.equal(o("sr33.11"), "missing")
})

test("Brčko and Montenegro: no reference ever cures an item", () => {
  for (const j of ["bih_brcko", "montenegro"]) {
    const c = EMPLOYMENT_CHECKLISTS[j]
    const ref = "Otkazni rok utvrđen je članom {{blank}} Pravilnika o radu poslodavca."
    const r = decideChecklist(
      { items: c.items.map((i) => ({ id: i.id, status: "by_reference", quote: ref, reference: { kind: "employer_act", names: "article" } })) },
      c,
      doc([ref]),
    )
    assert.ok(r.items.every((i) => i.outcome === "missing" || i.outcome === "not_applicable"), j)
  }
})

test("FBiH: a reference must name the article; naming the act alone does not cure", () => {
  const c = EMPLOYMENT_CHECKLISTS.bih_fbih
  const withArticle = "Otkazni rok utvrđen je članom {{blank}} Pravilnika o radu poslodavca."
  const actOnly = "Godišnji odmor utvrđuje se prema Pravilniku o radu poslodavca."
  const r = decideChecklist(
    {
      items: [
        { id: "fb24.k", status: "by_reference", quote: withArticle, reference: { kind: "employer_act", names: "article" } },
        { id: "fb24.j", status: "by_reference", quote: actOnly, reference: { kind: "employer_act", names: "act" } },
      ],
    },
    c,
    doc([withArticle, actOnly]),
  )
  const k = r.items.find((i) => i.id === "fb24.k")
  assert.equal(k?.outcome, "by_reference")
  assert.equal(k?.articleToFill, true)
  assert.equal(r.items.find((i) => i.id === "fb24.j")?.outcome, "missing")
})

test("compound items are split: each part needs its own clause (SR 4 title without description)", () => {
  const title = "Zaposleni će obavljati poslove na radnom mestu Komercijalista."
  const r = decideChecklist(
    { items: [stated("sr33.4a", title), { id: "sr33.4b", status: "absent", quote: "", reference: null }] },
    SR,
    doc([title]),
  )
  assert.equal(r.items.find((i) => i.id === "sr33.4a")?.outcome, "stated")
  assert.equal(r.items.find((i) => i.id === "sr33.4b")?.outcome, "missing")
  const me = EMPLOYMENT_CHECKLISTS.montenegro.items.filter((i) => i.id.startsWith("me31.14")).map((i) => i.id)
  assert.deepEqual(me, ["me31.14a", "me31.14b", "me31.14c", "me31.14d", "me31.14e"])
  for (const c of Object.values(EMPLOYMENT_CHECKLISTS)) {
    const parts = c.items.filter((i) => /[a-z0-9]$/.test(i.id) && /\(/.test(i.point))
    for (const p of parts) assert.ok(p.words.length > 0, p.id)
  }
})

test("the term decides fixed-term items only when its quote is grounded", () => {
  const term = "Ugovor se zaključuje na neodređeno vreme."
  const d = doc([term])
  const grounded = decideChecklist({ term: { kind: "indefinite", quote: term }, items: [] }, SR, d)
  assert.equal(grounded.items.find((i) => i.id === "sr33.7a")?.outcome, "not_applicable")
  const ungrounded = decideChecklist({ term: { kind: "indefinite", quote: "na neodređeno vreme od danas" }, items: [] }, SR, d)
  assert.equal(ungrounded.term, "unclear")
  assert.equal(ungrounded.items.find((i) => i.id === "sr33.7a")?.outcome, "missing")
  // RS item 8 applies only to an indefinite contract.
  const rs = decideChecklist({ term: { kind: "fixed", quote: term }, items: [] }, EMPLOYMENT_CHECKLISTS.bih_rs, d)
  assert.equal(rs.items.find((i) => i.id === "rs35.8")?.outcome, "not_applicable")
})

test("the model's own verdict is never read", () => {
  const d = doc(["Nešto sasvim drugo."])
  const r = decideChecklist({ complete: true, missing: [], verdict: "all present", items: [] }, SR, d)
  assert.equal(r.missing.length, SR.items.length - 0 - r.items.filter((i) => i.outcome === "not_applicable").length)
  assert.equal(decideChecklist("not json", SR, d).missing.length, r.missing.length)
})

test("the draft text includes parties, so the employer's name and seat can be quoted", () => {
  const text = draftText(doc(["Član."]))
  assert.match(text, /poslodavac, Alfa d\.o\.o\., Beograd, Knez Mihailova 1/)
})

test("validator: the employer's work rulebook may be named only with allowEmployerActs", () => {
  const d = doc(["Rokovi za isplatu zarade utvrđeni su Pravilnikom o radu poslodavca."])
  const without = validateContractDocument(d, { requiredAmountKeys: [] })
  assert.equal(without.ok, false)
  const withFlag = validateContractDocument(d, { requiredAmountKeys: [], allowEmployerActs: true })
  assert.ok(withFlag.ok, "errors" in withFlag ? withFlag.errors.join("; ") : "")
  const other = validateContractDocument(doc(["Primenjuje se Pravilnik o zaštiti na radu."]), { requiredAmountKeys: [], allowEmployerActs: true })
  assert.equal(other.ok, false, "other rulebooks stay forbidden")
  const article = validateContractDocument(doc(["Otkazni rok utvrđen je članom {{blank}} Pravilnika o radu poslodavca."]), {
    requiredAmountKeys: [],
    allowEmployerActs: true,
  })
  assert.ok(article.ok, "errors" in article ? article.errors.join("; ") : "")
})

const input: ContractGenerationInput = {
  documentKind: "Employment Contract",
  documentKey: "employment",
  jurisdiction: "serbia",
  secondaryJurisdiction: null,
  language: "sr",
  documentNumber: "",
  placeOfSigning: "Beograd",
  date: "2026-12-09",
  currency: "RSD",
  details: [{ label: "Employer name", value: "Alfa d.o.o." }],
  amounts: [],
  dates: [],
  courtVenue: "",
}

test("a clause that only asserts an item is met is ruled out in both prompts (SR 3, seen live 2026-12-10)", () => {
  assert.match(buildChecklistPromptBlock(SR), /Never write that a requirement is met/)
  assert.match(CHECKLIST_REPORT_SYSTEM_PROMPT, /only says the item is met, fulfilled, applies or will be set/)
  assert.match(CHECKLIST_REPORT_SYSTEM_PROMPT, /does not carry the item: report it "absent"/)
})

test("the checklist reaches the prompt only when the wizard asks for it", () => {
  const off = prepareContractRequest(input)
  assert.doesNotMatch(off.systemPrompt, /REQUIRED CONTENT/)
  assert.equal(off.validation.allowEmployerActs, undefined)
  const on = prepareContractRequest({ ...input, contentChecklist: true })
  assert.match(on.systemPrompt, /REQUIRED CONTENT — STRICT \(Zakon o radu, član 33\)/)
  assert.match(on.systemPrompt, /\[sr33\.13\]/)
  assert.match(on.systemPrompt, /EXCEPTION for this employment contract/)
  assert.equal(on.validation.allowEmployerActs, true)
  const lease = prepareContractRequest({ ...input, documentKey: "lease", contentChecklist: true })
  assert.doesNotMatch(lease.systemPrompt, /REQUIRED CONTENT/)
})

/* The wrapper, with a stubbed model ------------------------------------------------------------ */

const completeBodies = [
  "Ugovor se zaključuje na neodređeno vreme.",
  "Mesto rada je Beograd, Knez Mihailova 1.",
]
const reportFor = (d: ContractDocument, missingIds: string[]) =>
  JSON.stringify({
    term: { kind: "indefinite", quote: "Ugovor se zaključuje na neodređeno vreme." },
    items: SR.items
      .filter((i) => !missingIds.includes(i.id))
      .map((i) => ({ id: i.id, status: "stated", quote: d.articles[0].body, reference: null })),
  })

async function runWrapper(draftReplies: string[], reportReplies: string[], now?: () => number) {
  const p = prepareContractRequest({ ...input, contentChecklist: true })
  const calls: string[] = []
  const r = await generateEmploymentWithChecklist({
    call: async (_s, u) => {
      calls.push(`draft:${u.includes("It omits these items") ? "redraft" : "first"}`)
      return { content: draftReplies.shift() ?? "{}", tokensUsed: 1, costUsd: 0 }
    },
    reportCall: async () => {
      calls.push("report")
      return { content: reportReplies.shift() ?? "{}", tokensUsed: 1, costUsd: 0 }
    },
    systemPrompt: p.systemPrompt,
    userPrompt: p.userPrompt,
    validation: p.validation,
    fixed: p.fixed,
    checklist: SR,
    now,
  })
  return { r, calls }
}

test("complete first draft: two calls, nothing missing", async () => {
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d)], [reportFor(d, [])])
  assert.deepEqual(calls, ["draft:first", "report"])
  assert.equal(r.checklist?.missing.length, 0)
  assert.equal(r.checklist?.redrafted, false)
  assert.equal(r.checklistLog?.report_calls, 1)
})

test("an item missing: one redraft, a second report, the redraft is kept when it is better", async () => {
  const d1 = doc(completeBodies)
  const d2 = doc([...completeBodies, "Stručna sprema: {{blank}}."])
  const { r, calls } = await runWrapper([JSON.stringify(d1), JSON.stringify(d2)], [reportFor(d1, ["sr33.3"]), reportFor(d2, [])])
  assert.deepEqual(calls, ["draft:first", "report", "draft:redraft", "report"])
  assert.equal(r.checklist?.redrafted, true)
  assert.deepEqual(r.checklist?.missing, [])
  assert.deepEqual(r.checklistLog?.missing_first, ["sr33.3"])
  assert.ok("document" in r && r.document.articles.length === 3)
})

test("still missing after the redraft: named, never redrafted twice", async () => {
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d), JSON.stringify(d)], [reportFor(d, ["sr33.3"]), reportFor(d, ["sr33.3"])])
  assert.equal(calls.filter((c) => c === "draft:redraft").length, 1)
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
})

test("a redraft that fails validation keeps the first draft and names its gaps", async () => {
  const d = doc(completeBodies)
  const bad = JSON.stringify(doc(["Zarada iznosi 100.000 dinara."]))
  const { r, calls } = await runWrapper([JSON.stringify(d), bad, bad], [reportFor(d, ["sr33.3"])])
  assert.deepEqual(calls, ["draft:first", "report", "draft:redraft", "draft:redraft"])
  assert.ok(r.ok)
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklistLog?.redraft_skipped, "validation_failed")
})

test("no redraft once the time budget is spent", async () => {
  let t = 0
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d)], [reportFor(d, ["sr33.3"])], () => (t += 20_000))
  assert.deepEqual(calls, ["draft:first", "report"])
  assert.equal(r.checklistLog?.redraft_skipped, "time_budget")
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
})

test("an unreadable report: the contract is returned, the check says it did not run", async () => {
  const d = doc(completeBodies)
  const { r } = await runWrapper([JSON.stringify(d)], ["not json"])
  assert.ok(r.ok)
  assert.equal(r.checklist?.checked, false)
  assert.equal(r.checklistLog?.report_failed, true)
})
