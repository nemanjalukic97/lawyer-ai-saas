/**
 * Employment content checklist: the program's decision, the quote check, the validator exemption and
 * the draft-report-redraft wrapper, with a stubbed model.
 * Run: npx tsx --test lib/employmentChecklist.test.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { CONTRACT_ANCHORS } from "./contractAnchor"
import { validateContractDocument, type ContractDocument } from "./contractDocument"
import {
  CONTRACT_DEADLINE_MS,
  generateEmploymentWithChecklist,
  givenValueList,
  prepareContractRequest,
  type ContractGenerationInput,
} from "./contractGeneration"
import {
  buildChecklistPromptBlock,
  buildRedraftPrompt,
  CHECKLIST_REPORT_SYSTEM_PROMPT,
  decideChecklist,
  draftText,
  EMPLOYMENT_CHECKLISTS,
  employmentChecklist,
  PARTY_ITEM_IDS,
  quoteInText,
  valueFromDetails,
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

test("SI 31(2) is satisfied by a reference to the kind of act; HR 15(2) still needs the act identified", () => {
  const siClause = "Letni dopust se določi v skladu s kolektivno pogodbo ali splošnim aktom delodajalca."
  const si = decideChecklist(
    { items: [{ id: "si31.10", status: "by_reference", quote: siClause, reference: { kind: "collective_agreement", names: "none" } }] },
    EMPLOYMENT_CHECKLISTS.slovenia,
    doc([siClause]),
  )
  assert.equal(si.items.find((i) => i.id === "si31.10")?.outcome, "by_reference")
  // Not curable: alineja 8 (osnovna plača) must be stated even in Slovenia.
  const pay = "Osnovna plača se določi v skladu s kolektivno pogodbo."
  const si8 = decideChecklist(
    { items: [{ id: "si31.8", status: "by_reference", quote: pay, reference: { kind: "collective_agreement", names: "none" } }] },
    EMPLOYMENT_CHECKLISTS.slovenia,
    doc([pay]),
  )
  assert.equal(si8.items.find((i) => i.id === "si31.8")?.outcome, "missing")
  const hrClause = "Godišnji odmor određuje se u skladu s kolektivnim ugovorom ili pravilnikom."
  const hr = decideChecklist(
    { items: [{ id: "hr15.6", status: "by_reference", quote: hrClause, reference: { kind: "collective_agreement", names: "none" } }] },
    EMPLOYMENT_CHECKLISTS.croatia,
    doc([hrClause]),
  )
  assert.equal(hr.items.find((i) => i.id === "hr15.6")?.outcome, "missing")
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

type WrapperExtra = Partial<Parameters<typeof generateEmploymentWithChecklist>[0]> & {
  /** Runs before each stubbed call: e.g. advance a fake clock or abort the signal. */
  onCall?: (kind: string) => void
}

async function runWrapper(draftReplies: string[], reportReplies: string[], extra: WrapperExtra = {}) {
  const p = prepareContractRequest({ ...input, contentChecklist: true })
  const calls: string[] = []
  const prompts: string[] = []
  const { onCall, ...opts } = extra
  const r = await generateEmploymentWithChecklist({
    call: async (_s, u, signal) => {
      const kind = `draft:${u.includes("Your previous contract was") ? "redraft" : "first"}`
      onCall?.(kind)
      if (signal?.aborted) throw new Error("aborted")
      calls.push(kind)
      prompts.push(u)
      return { content: draftReplies.shift() ?? "{}", tokensUsed: 1, costUsd: 0 }
    },
    reportCall: async (_s, _u, signal) => {
      onCall?.("report")
      if (signal?.aborted) throw new Error("aborted")
      calls.push("report")
      return { content: reportReplies.shift() ?? "{}", tokensUsed: 1, costUsd: 0 }
    },
    systemPrompt: p.systemPrompt,
    userPrompt: p.userPrompt,
    validation: p.validation,
    fixed: p.fixed,
    checklist: SR,
    ...opts,
  })
  return { r, calls, prompts }
}

test("complete first draft: two calls, nothing missing", async () => {
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d)], [reportFor(d, [])])
  assert.deepEqual(calls, ["draft:first", "report"])
  assert.equal(r.checklist?.missing.length, 0)
  assert.equal(r.checklist?.redrafted, false)
  assert.equal(r.checklistLog?.report_calls, 1)
  assert.equal(r.checklist?.redraftDropped, null)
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
  assert.equal(r.checklist?.redraftDropped, null)
})

test("still missing after the redraft: named, never redrafted twice", async () => {
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d), JSON.stringify(d)], [reportFor(d, ["sr33.3"]), reportFor(d, ["sr33.3"])])
  assert.equal(calls.filter((c) => c === "draft:redraft").length, 1)
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklist?.redraftDropped, null)
})

test("a redraft that fails validation keeps the first draft and names its gaps", async () => {
  const d = doc(completeBodies)
  const bad = JSON.stringify(doc(["Zarada iznosi 100.000 dinara."]))
  const { r, calls } = await runWrapper([JSON.stringify(d), bad, bad], [reportFor(d, ["sr33.3"])])
  // The redraft makes ONE attempt: no validation retry inside the deadline.
  assert.deepEqual(calls, ["draft:first", "report", "draft:redraft"])
  assert.ok(r.ok)
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklistLog?.redraft_skipped, "validation_failed")
  assert.equal(r.checklist?.redraftDropped, "unfinished")
})

test("a redraft with more flagged items than the first draft is dropped as no better", async () => {
  const d = doc(completeBodies)
  const { r } = await runWrapper([JSON.stringify(d), JSON.stringify(d)], [reportFor(d, ["sr33.3"]), reportFor(d, ["sr33.3", "sr33.4a"])])
  assert.equal(r.checklist?.redrafted, false)
  assert.equal(r.checklist?.redraftDropped, "not_better")
})

test("a redraft whose check cannot be read was never compared: unfinished, not 'no better'", async () => {
  const d = doc(completeBodies)
  const { r } = await runWrapper([JSON.stringify(d), JSON.stringify(d)], [reportFor(d, ["sr33.3"]), "not json"])
  assert.equal(r.checklist?.redraftDropped, "unfinished")
})

test("deadline: no redraft starts without time for one attempt and its report", async () => {
  // Request started at 0, deadline 55 s; the first draft and report end at 31 s: 24 s left < 25 s.
  let t = 0
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d)], [reportFor(d, ["sr33.3"])], {
    now: () => t,
    deadlineAt: 55_000,
    onCall: (k) => (t += k === "report" ? 14_000 : 17_000),
  })
  assert.deepEqual(calls, ["draft:first", "report"])
  assert.equal(r.checklistLog?.redraft_skipped, "time_budget")
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklist?.redraftDropped, "unfinished")
})

test("deadline: with time left the redraft runs; 25 s is enough to start", async () => {
  let t = 0
  const d1 = doc(completeBodies)
  const d2 = doc([...completeBodies, "Stručna sprema: {{blank}}."])
  const { r, calls } = await runWrapper([JSON.stringify(d1), JSON.stringify(d2)], [reportFor(d1, ["sr33.3"]), reportFor(d2, [])], {
    now: () => t,
    deadlineAt: 55_000,
    onCall: (k) => (t += k === "report" ? 10_000 : 10_000),
  })
  assert.deepEqual(calls, ["draft:first", "report", "draft:redraft", "report"])
  assert.equal(r.checklist?.redrafted, true)
})

test("deadline: aborted during the redraft, the first draft stands with its gaps named", async () => {
  const ctrl = new AbortController()
  const d = doc(completeBodies)
  const { r, calls } = await runWrapper([JSON.stringify(d), JSON.stringify(d)], [reportFor(d, ["sr33.3"])], {
    signal: ctrl.signal,
    onCall: (k) => {
      if (k === "draft:redraft") ctrl.abort()
    },
  })
  assert.deepEqual(calls, ["draft:first", "report"])
  assert.ok(r.ok && "document" in r)
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklist?.redrafted, false)
  assert.equal(r.checklistLog?.redraft_skipped, "deadline")
  assert.equal(r.checklist?.redraftDropped, "unfinished")
})

test("deadline: aborted during the redraft's report, the first draft stands", async () => {
  const ctrl = new AbortController()
  const d1 = doc(completeBodies)
  const d2 = doc([...completeBodies, "Stručna sprema: {{blank}}."])
  let reports = 0
  const { r } = await runWrapper([JSON.stringify(d1), JSON.stringify(d2)], [reportFor(d1, ["sr33.3"]), reportFor(d2, [])], {
    signal: ctrl.signal,
    onCall: (k) => {
      if (k === "report" && ++reports === 2) ctrl.abort()
    },
  })
  assert.ok("document" in r && r.document.articles.length === 2, "first draft kept")
  assert.deepEqual(r.checklist?.missing, ["sr33.3"])
  assert.equal(r.checklistLog?.redraft_skipped, "deadline")
  assert.equal(r.checklist?.redraftDropped, "unfinished")
})

// The slowest value of each phase over the 23 contracts logged on gpt-6.2-sol (22 to 24 Dec 2026).
async function runAtSlowestPhases(deadlineMs: number) {
  let t = 4_100
  const ctrl = new AbortController()
  const d1 = doc(completeBodies)
  const d2 = doc([...completeBodies, "Stručna sprema: {{blank}}."])
  const { r } = await runWrapper([JSON.stringify(d1), JSON.stringify(d2)], [reportFor(d1, ["sr33.3"]), reportFor(d2, [])], {
    now: () => t,
    deadlineAt: deadlineMs,
    signal: ctrl.signal,
    onCall: (k) => {
      t += k === "report" ? 17_400 : 18_200
      if (t > deadlineMs) ctrl.abort()
    },
  })
  return r
}

test("route deadline: the slowest phases seen, one after another, still end in a checked redraft", async () => {
  const r = await runAtSlowestPhases(CONTRACT_DEADLINE_MS)
  assert.equal(r.checklist?.redrafted, true)
  assert.deepEqual(r.checklist?.missing, [])
  // The former 55 s did not allow it.
  assert.equal((await runAtSlowestPhases(55_000)).checklist?.redrafted, false)
})

test("route deadline: maxDuration leaves 5 s after it, within the plan's 300 s", () => {
  // Next reads maxDuration from the source, so it has to be a literal and cannot be computed.
  const route = readFileSync(new URL("../app/api/ai/route.ts", import.meta.url), "utf8")
  const maxDuration = Number(/^export const maxDuration = (\d+)\r?$/m.exec(route)?.[1])
  assert.ok(maxDuration * 1000 >= CONTRACT_DEADLINE_MS + 5_000, `maxDuration ${maxDuration}`)
  assert.ok(maxDuration <= 300)
})

test("given values: a stated value must be a placeholder or one of the user's details", () => {
  const given = ["Beograd", "Alfa d.o.o.", "Marko Marković", "Komercijalista", "Glavna ulica 2, Beograd", "Neodređeno vreme"]
  // Case endings and Cyrillic still count as the user's value.
  assert.ok(valueFromDetails("Zaposleni obavlja poslove komercijaliste.", given))
  assert.ok(valueFromDetails("Ugovor se zaključuje sa Markom Markovićem.", given))
  assert.ok(valueFromDetails("Запослени Марко Марковић, Главна улица 2, Београд.", given))
  assert.ok(valueFromDetails("Radni odnos se zasniva na neodređeno vreme.", given))
  // The user typed ekavian; the contract is ijekavian (RS, ME, FBiH, HR).
  assert.ok(valueFromDetails("Ugovor se zaključuje na neodređeno vrijeme.", given))
  assert.ok(valueFromDetails("Osnovna zarada iznosi {{amount:grossSalary}}.", given))
  // Values the user never gave (live 2026-12-12).
  assert.ok(!valueFromDetails("Radno vreme je puno radno vreme.", given))
  assert.ok(!valueFromDetails("Opis poslova uključuje prodaju i promociju proizvoda.", given))
  // Every word of a value must be there, and a number exactly.
  assert.ok(!valueFromDetails("Prebivalište: Glavna ulica 7, Novi Sad.", given))
  assert.ok(!valueFromDetails("Marko je zaposlen.", given))
})

test("given values: an invented value is unverified with its clause; without given values nothing changes", () => {
  const full = "Radno vreme je puno radno vreme."
  const title = "Naziv poslova je Komercijalista."
  const report = { items: [stated("sr33.9", full), stated("sr33.4a", title)] }
  const r = decideChecklist(report, SR, doc([full, title]), ["Komercijalista"])
  const nine = r.items.find((i) => i.id === "sr33.9")
  assert.equal(nine?.outcome, "unverified")
  assert.equal(nine?.quote, full)
  assert.equal(r.items.find((i) => i.id === "sr33.4a")?.outcome, "stated")
  assert.ok(r.unverified.includes("sr33.9"))
  assert.ok(!r.missing.includes("sr33.9"))
  assert.equal(decideChecklist(report, SR, doc([full, title])).items.find((i) => i.id === "sr33.9")?.outcome, "stated")
})

test("given values: an unverified value triggers the redraft, which is told to blank it", async () => {
  const full = "Radno vreme je puno radno vreme."
  const d1 = doc([...completeBodies, full])
  const d2 = doc([...completeBodies, "Radno vreme: {{blank}}."])
  const items = (d: ContractDocument, nine: string) =>
    JSON.stringify({
      term: { kind: "indefinite", quote: "Ugovor se zaključuje na neodređeno vreme." },
      items: SR.items.map((i) =>
        i.id === "sr33.9"
          ? { id: i.id, status: "stated", quote: nine, reference: null }
          : { id: i.id, status: "blank", quote: d.articles[0].body.replace(/\.$/, "") + " {{blank}}", reference: null },
      ),
    })
  const { r, calls, prompts } = await runWrapper([JSON.stringify(d1), JSON.stringify(d2)], [items(d1, full), items(d2, "Radno vreme: {{blank}}.")], {
    givenValues: ["Beograd", "Knez Mihailova 1"],
  })
  assert.deepEqual(calls, ["draft:first", "report", "draft:redraft", "report"])
  assert.match(prompts[1], /not in the details given above[\s\S]*\[sr33\.9\]/)
  assert.deepEqual(r.checklistLog?.unverified_first, ["sr33.9"])
  assert.equal(r.checklist?.redrafted, true)
})

test("parties pointer (HR 1b, live 2026-12-12): resolved by quoting the parties' entry, never trusted", () => {
  const HR = EMPLOYMENT_CHECKLISTS.croatia
  const d: ContractDocument = {
    ...doc([
      "Ugovorne strane ovog ugovora su Alfa d.o.o. kao poslodavac i Marko Marković kao radnik. Njihova prebivališta, odnosno sjedišta su navedena u uvodu ovog ugovora.",
      "Radno vrijeme: {{blank}}.",
    ]),
    parties: [
      { role: "Poslodavac", name: "Alfa d.o.o.", address: "Glavna ulica 1, Zagreb" },
      { role: "Radnik", name: "Marko Marković", address: "Glavna ulica 2, Zagreb" },
    ],
  }
  const given = ["Zagreb", "Alfa d.o.o.", "Glavna ulica 1, Zagreb", "Marko Marković", "Glavna ulica 2, Zagreb"]
  const pointer = "Njihova prebivališta, odnosno sjedišta su navedena u uvodu ovog ugovora."
  const partyLine = "Radnik, Marko Marković, Glavna ulica 2, Zagreb"
  const out = (items: unknown[]) => decideChecklist({ items }, HR, d, given).items
  // The pointer sentence alone carries no value: still unverified.
  assert.equal(out([stated("hr15.1b", pointer)]).find((i) => i.id === "hr15.1b")?.outcome, "unverified")
  // Quoting what it points at: found in the draft and the user's own address → stated.
  assert.equal(out([stated("hr15.1b", partyLine)]).find((i) => i.id === "hr15.1b")?.outcome, "stated")
  // A party line quoted for a non-party item (working hours) does not carry it.
  assert.equal(out([stated("hr15.9", partyLine)]).find((i) => i.id === "hr15.9")?.outcome, "missing")
  // "As stated above" about something not there: the quote must be in the draft.
  assert.equal(out([stated("hr15.1b", "Radnik, Marko Marković, Ilica 5, Split")]).find((i) => i.id === "hr15.1b")?.outcome, "missing")
  // A parties block whose address is not the user's: found, but not from the details.
  const odd: ContractDocument = { ...d, parties: [d.parties[0], { role: "Radnik", name: "Marko Marković", address: "Ilica 5, Split" }] }
  const oddLine = "Radnik, Marko Marković, Ilica 5, Split"
  assert.equal(
    decideChecklist({ items: [stated("hr15.1b", oddLine)] }, HR, odd, ["Glavna ulica 2, Zagreb"]).items.find((i) => i.id === "hr15.1b")?.outcome,
    "unverified",
  )
  // Every party item id exists in its checklist.
  const all = new Set(Object.values(EMPLOYMENT_CHECKLISTS).flatMap((c) => c.items.map((i) => i.id)))
  for (const id of PARTY_ITEM_IDS) assert.ok(all.has(id), id)
})

test("Brčko l (live 2026-12-12): the item names the general act, so naming it with a {{blank}} is a blank", () => {
  const BD = EMPLOYMENT_CHECKLISTS.bih_brcko
  const ok = "Druge informacije u vezi s uslovima rada utvrđene su općim aktom poslodavca: {{blank}}."
  const bare = "Drugi podaci u vezi s uslovima rada utvrđeni su općim aktom poslodavca."
  const art = "Drugi podaci u vezi s uslovima rada uređeni su članom {{blank}} Pravilnika o radu poslodavca."
  const out = (q: string, status = "by_reference") =>
    decideChecklist(
      { items: [{ id: "bd24.l", status, quote: q, reference: { kind: "employer_act", names: "act" } }] },
      BD,
      doc([q]),
    ).items.find((i) => i.id === "bd24.l")?.outcome
  assert.equal(out(ok), "blank")
  assert.equal(out(ok, "blank"), "blank")
  // No blank: a bare reference, which Brčko does not allow.
  assert.equal(out(bare), "missing")
  // A blank article number is still a reference.
  assert.equal(out(art), "missing")
  // Only the item that names the act: Brčko item g (working hours) with the same shape stays missing.
  const g = "Raspored radnog vremena utvrđen je općim aktom poslodavca: {{blank}}."
  assert.equal(
    decideChecklist({ items: [{ id: "bd24.g2", status: "by_reference", quote: g, reference: { kind: "employer_act", names: "act" } }] }, BD, doc([g]))
      .items.find((i) => i.id === "bd24.g2")?.outcome,
    "missing",
  )
  // The drafting line says to write the conditions or a blank.
  assert.match(buildChecklistPromptBlock(BD), /\[bd24\.l\][^\n]*write the conditions themselves, or \{\{blank\}\}/)
})

test("every drafting item line states the reference rule the program enforces", () => {
  const C = EMPLOYMENT_CHECKLISTS
  const line = (j: string, id: string) =>
    buildChecklistPromptBlock(C[j]).split("\n").find((l) => l.startsWith(`- [${id}]`)) ?? ""
  const NOT = /a reference to another act does NOT satisfy this item/
  assert.match(line("bih_brcko", "bd24.l"), /does NOT satisfy/)
  for (const i of C.montenegro.items) assert.match(line("montenegro", i.id), NOT, i.id)
  assert.match(line("bih_fbih", "fb24.g1"), /corresponding ARTICLE/)
  assert.match(line("bih_rs", "rs35.5a"), /PROVISIONS/)
  assert.match(line("serbia", "sr33.11"), /names the act that governs it/)
  assert.match(line("serbia", "sr33.1"), NOT)
  assert.match(line("croatia", "hr15.6"), /names the act that governs it/)
  // Slovenia: blank unless the lawyer's own input names the agreement or act (the law would accept less).
  const si = C.slovenia.items.filter((i) => i.curable)
  assert.equal(si.length, 8)
  for (const i of si) assert.match(line("slovenia", i.id), /\{\{blank\}\} where it goes; a reference .* ONLY if the Details or the lawyer's additional instructions name that agreement or act/, i.id)
  assert.match(buildChecklistPromptBlock(C.slovenia), /Where they name none, write \{\{blank\}\} for the value/)
  assert.doesNotMatch(buildChecklistPromptBlock(C.slovenia), /no particular act need be named/)
  const redraft = buildRedraftPrompt("REQ", doc(["x"]), C.bih_brcko, ["bd24.l"])
  assert.match(redraft, /counts as omitting it: replace that sentence, do not keep it/)
  assert.match(redraft, /\[bd24\.l\][^\n]*does NOT satisfy/)
})

test("first draft: with the checklist the prompt asks for {{blank}}, names the defaults, and keeps given values", () => {
  const on = prepareContractRequest({ ...input, contentChecklist: true })
  assert.doesNotMatch(on.systemPrompt, /use a neutral formulation/)
  assert.match(on.systemPrompt, /if information is missing, write \{\{blank\}\}/)
  assert.match(on.systemPrompt, /VALUES — STRICT/)
  assert.match(on.systemPrompt, /do not write a job description from the job title; do not assume full-time/)
  assert.match(on.systemPrompt, /every value the Details do give is stated in full/)
  // Other contracts keep the general rule.
  assert.match(prepareContractRequest(input).systemPrompt, /use a neutral formulation/)
  assert.match(prepareContractRequest({ ...input, documentKey: "lease", contentChecklist: true }).systemPrompt, /use a neutral formulation/)
})

test("given values: the lawyer's additional instructions count, phrase by phrase", () => {
  const v = givenValueList("Beograd", [{ label: "Job title", value: "Komercijalista" }], "Probni rad 3 mjeseca, zabrana konkurencije 12 mjeseci.")
  assert.deepEqual(v, ["Beograd", "Komercijalista", "Probni rad 3 mjeseca", "zabrana konkurencije 12 mjeseci"])
  assert.ok(valueFromDetails("Probni rad traje 3 mjeseca.", v))
  assert.deepEqual(
    prepareContractRequest({ ...input, contentChecklist: true, additionalInstructions: "Probni rad 3 mjeseca" }).givenValues,
    ["Beograd", "Alfa d.o.o.", "Probni rad 3 mjeseca"],
  )
})

test("given values: every typed detail, no placeholders, bounded; only with the checklist", () => {
  const v = givenValueList("Beograd", [
    { label: "Job title", value: " Komercijalista " },
    { label: "Salary", value: "use {{amount:grossSalary}}" },
    { label: "Empty", value: "" },
  ])
  assert.deepEqual(v, ["Beograd", "Komercijalista"])
  assert.equal(givenValueList("x", Array.from({ length: 100 }, (_, i) => ({ label: "l", value: `v${i}` }))).length, 60)
  assert.equal(prepareContractRequest(input).givenValues, undefined)
  assert.deepEqual(prepareContractRequest({ ...input, contentChecklist: true }).givenValues, ["Beograd", "Alfa d.o.o."])
})

test("an unreadable report: the contract is returned, the check says it did not run", async () => {
  const d = doc(completeBodies)
  const { r } = await runWrapper([JSON.stringify(d)], ["not json"])
  assert.ok(r.ok)
  assert.equal(r.checklist?.checked, false)
  assert.equal(r.checklistLog?.report_failed, true)
})
