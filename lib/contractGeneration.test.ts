/**
 * The validate-and-retry loop and prompt preparation, with a stubbed model.
 * Run: npx tsx --test lib/contractGeneration.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { UnparseableDateError } from "./contractDate"
import {
  DEFAULT_CURRENCY_BY_JURISDICTION,
  generateContractDocument,
  prepareContractRequest,
  type ContractGenerationInput,
} from "./contractGeneration"

const input: ContractGenerationInput = {
  documentKind: "Lease/Rental Agreement",
  documentKey: "lease",
  jurisdiction: "bih_rs",
  secondaryJurisdiction: "montenegro",
  language: "bs",
  documentNumber: "",
  placeOfSigning: "Bijeljina",
  date: "2026-11-24",
  currency: "BAM",
  details: [
    { label: "Landlord full name", value: "Marko Marković" },
    { label: "Property address", value: "" },
  ],
  amounts: [{ key: "monthlyRent", label: "Monthly rent", raw: "800" }],
  dates: [
    { key: "leaseStartDate", label: "Lease start date", iso: "2027-02-01" },
    { key: "handoverDate", label: "Handover date", iso: "" },
  ],
  courtVenue: "",
}

function doc(body: string, numbers = [1, 2]) {
  return JSON.stringify({
    documentNumber: "IGNORED",
    place: "IGNORED",
    date: "IGNORED",
    legalBasis: "IGNORED",
    title: "Ugovor o zakupu",
    parties: [
      { role: "zakupodavac", name: "Marko Marković", address: "Bijeljina" },
      { role: "zakupac", name: "Ana Anić", address: "Ugljevik" },
    ],
    recital: null,
    articles: [
      { number: numbers[0], rubrika: "Zakupnina", body: `${body} Zakup počinje {{date:leaseStartDate}}.` },
      { number: numbers[1], rubrika: "Rješavanje Sporova", body: "Nadležan je {{courtVenue}}." },
    ],
    signatories: [
      { role: "Zakupodavac", name: "Marko Marković" },
      { role: "Zakupac", name: "Ana Anić" },
    ],
    closing: null,
  })
}

test("default currency follows the jurisdiction", () => {
  assert.deepEqual(DEFAULT_CURRENCY_BY_JURISDICTION, {
    serbia: "RSD",
    croatia: "EUR",
    bih_fbih: "BAM",
    bih_rs: "BAM",
    bih_brcko: "BAM",
    montenegro: "EUR",
    slovenia: "EUR",
  })
})

test("prepareContractRequest renders amounts, names both jurisdictions, marks missing details", () => {
  const p = prepareContractRequest(input)
  assert.equal(p.amounts.monthlyRent, "800,00 KM (osamsto konvertibilnih maraka)")
  assert.deepEqual(p.validation, {
    requiredAmountKeys: ["monthlyRent"],
    requiredDateKeys: ["leaseStartDate"],
    optionalDateKeys: ["contractDate"],
    forbidNet: false,
    reflex: "ijekavian",
    variety: "bosnian",
    euroName: "euro",
    reflexAllow: ["bijeljina", "marko", "marković"],
  })
  assert.deepEqual(p.fixed, { documentNumber: null, place: "Bijeljina", date: "24.11.2026. godine", legalBasis: null })
  assert.match(p.systemPrompt, /GOVERNED by the law of Republika Srpska/)
  assert.match(p.systemPrompt, /ADDITIONALLY relevant/)
  assert.match(p.systemPrompt, /\{\{amount:monthlyRent\}\}/)
  assert.match(p.userPrompt, /Property address: not given — write \{\{blank\}\}/)
})

test("dates reach the model only as placeholders, with their long form shown", () => {
  const p = prepareContractRequest(input)
  assert.deepEqual(p.dates, {
    leaseStartDate: "1. februara 2027. godine",
    contractDate: "24. novembra 2026. godine",
  })
  assert.match(p.systemPrompt, /DATES — STRICT/)
  assert.match(p.systemPrompt, /\{\{date:leaseStartDate\}\} {2}— Lease start date: 1\. februara 2027\. godine/)
  assert.match(p.systemPrompt, /\{\{date:contractDate\}\} {2}— the date of this contract \(optional/)
  assert.match(p.systemPrompt, /never write "godine" after it/)
  assert.match(p.userPrompt, /- Lease start date: use \{\{date:leaseStartDate\}\}/)
  assert.match(p.userPrompt, /- Handover date: not given — write \{\{blank\}\}/)
  // The ISO value never reaches the model.
  assert.doesNotMatch(p.systemPrompt + p.userPrompt, /2027-02-01|2026-11-24/)

  const sl = prepareContractRequest({ ...input, language: "sl" })
  assert.equal(sl.fixed.date, "24. 11. 2026")
  assert.equal(sl.dates.leaseStartDate, "1. februarja 2027")
  assert.doesNotMatch(sl.systemPrompt, /godine/)
  const hr = prepareContractRequest({ ...input, language: "hr" })
  assert.equal(hr.dates.leaseStartDate, "1. veljače 2027. godine")
  assert.equal(hr.fixed.date, "24.11.2026. godine")
})

test("a supplied date that does not parse stops generation with a named error; an empty one is 'not given'", () => {
  assert.throws(
    () => prepareContractRequest({ ...input, dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "2027-02-30" }] }),
    (e: unknown) =>
      e instanceof UnparseableDateError &&
      e.field === "Lease start date" &&
      e.value === "2027-02-30" &&
      /Lease start date: "2027-02-30" is not a valid date/.test(e.message),
  )
  assert.throws(
    () => prepareContractRequest({ ...input, dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "01.02.2027" }] }),
    UnparseableDateError,
  )
  // The contract's own date is always supplied; it fails the same way.
  for (const date of ["", "24.11.2026", "2026-11-31"]) {
    assert.throws(() => prepareContractRequest({ ...input, date }), (e: unknown) => e instanceof UnparseableDateError && e.field === "Contract date", date)
  }
  // Empty means the user did not give it: a {{blank}} line, not an error.
  const p = prepareContractRequest({ ...input, dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "" }] })
  assert.match(p.userPrompt, /- Lease start date: not given — write \{\{blank\}\}/)
  assert.deepEqual(p.validation.requiredDateKeys, [])
})

test("a bare date from the model is rejected and the retry names the placeholder", async () => {
  const p = prepareContractRequest(input)
  const prompts: string[] = []
  const replies = [
    doc("Zakupnina iznosi {{amount:monthlyRent}}, počevši od 2027-02-01.").replace("Zakup počinje {{date:leaseStartDate}}.", ""),
    doc("Zakupnina iznosi {{amount:monthlyRent}}."),
  ]
  const r = await generateContractDocument({
    call: async (_s, u) => {
      prompts.push(u)
      return { content: replies[prompts.length - 1], tokensUsed: 1, costUsd: 0 }
    },
    systemPrompt: p.systemPrompt,
    userPrompt: p.userPrompt,
    validation: p.validation,
    fixed: p.fixed,
  })
  assert.equal(prompts.length, 2)
  assert.match(prompts[1], /a date appears outside a placeholder in article 1: "2027-02-01"/)
  assert.match(prompts[1], /\{\{date:leaseStartDate\}\} is missing/)
  assert.ok("document" in r)
})

test("the court the user typed never reaches the model", () => {
  const p = prepareContractRequest({ ...input, courtVenue: "Osnovni sud u Bijeljini" })
  assert.doesNotMatch(p.userPrompt + p.systemPrompt, /Osnovni sud u Bijeljini/)
})

test("employment forbids net and asks for gross wording; Slovenian court example", () => {
  const p = prepareContractRequest({
    ...input,
    documentKey: "employment",
    language: "sl",
    amounts: [{ key: "grossSalary", label: "Gross salary", raw: "2000" }],
  })
  assert.equal(p.validation.forbidNet, true)
  assert.match(p.systemPrompt, /bruto plača/)
  assert.match(p.systemPrompt, /je pristojno \{\{courtVenue\}\}/)
})

test("a failed first attempt is retried once with the specific failures", async () => {
  const prompts: string[] = []
  const replies = [doc("Zakupnina iznosi 800 KM.", [1, 3]), doc("Zakupnina iznosi {{amount:monthlyRent}}.")]
  const p = prepareContractRequest(input)
  const logged: number[] = []
  const r = await generateContractDocument({
    call: async (_s, u) => {
      prompts.push(u)
      return { content: replies[prompts.length - 1], tokensUsed: 10, costUsd: 0.001 }
    },
    systemPrompt: p.systemPrompt,
    userPrompt: p.userPrompt,
    validation: p.validation,
    fixed: p.fixed,
    log: (a) => logged.push(a.attempt),
  })
  assert.equal(prompts.length, 2)
  assert.match(prompts[1], /It failed these checks:/)
  assert.match(prompts[1], /not numbered 1\.\.2/)
  assert.match(prompts[1], /amount appears outside a placeholder in article 1: "800 KM"/)
  assert.deepEqual(logged, [1, 2])
  assert.ok("document" in r)
  if (!("document" in r)) return
  assert.equal(r.attempts[0].ok, false)
  assert.equal(r.attempts[1].ok, true)
  assert.equal(r.tokensUsed, 20)
  // Fields we own override whatever the model returned.
  assert.equal(r.document.place, "Bijeljina")
  assert.equal(r.document.date, "24.11.2026. godine")
  assert.equal(r.document.documentNumber, null)
  assert.equal(r.document.legalBasis, null)
  assert.equal(r.document.articles[1].rubrika, "Rješavanje sporova")
})

test("two failures return the last errors and both attempts", async () => {
  const p = prepareContractRequest(input)
  let calls = 0
  const r = await generateContractDocument({
    call: async () => {
      calls++
      return { content: calls === 1 ? "not json" : doc("Zakupnina iznosi 800 KM."), tokensUsed: 5, costUsd: 0 }
    },
    systemPrompt: p.systemPrompt,
    userPrompt: p.userPrompt,
    validation: p.validation,
    fixed: p.fixed,
  })
  assert.equal(calls, 2)
  assert.ok("errors" in r)
  if (!("errors" in r)) return
  assert.match(r.attempts[0].errors[0], /not valid JSON/)
  assert.ok(r.errors.some((e) => /800 KM/.test(e)))
})
