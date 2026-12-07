import test from "node:test"
import assert from "node:assert/strict"
import { buildClaimKindUserPrompt, decideClaimKind, parseClaimKind, type ClaimKindReport } from "./claimKindDerivation"

const FACTS = "Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Obe stranke su fizička lica."
const SALE = "Tužilac i tuženi su privredna društva. Tužilac je tuženom isporučio građevinski materijal. Faktura nije plaćena."
const NOSTATUS = "Tužilac je tuženom isporučio građevinski materijal. Faktura na 12.000 eura dospjela je na naplatu 1.4.2023."
const CYR = "Тужилац и тужени су привредна друштва. Фактура за испоручену робу није плаћена."

const ans = (o: Record<string, string>) =>
  JSON.stringify({ claim_basis: "", claimant: "not_stated", claimant_basis: "", defendant: "not_stated", defendant_basis: "", ...o })

test("decideClaimKind: every row of the table", () => {
  const r = (claim: ClaimKindReport["claim"], claimant: ClaimKindReport["claimant"] = "not_stated", defendant: ClaimKindReport["defendant"] = "not_stated") =>
    decideClaimKind({ claim, claimant, defendant })
  assert.deepEqual(r("special", "legal_person", "legal_person"), { withheld: "outside_taxonomy" })
  assert.deepEqual(r("unclear"), { withheld: "unclear" })
  assert.deepEqual(r("loan", "legal_person", "legal_person"), { kind: "general" })
  assert.deepEqual(r("other_debt"), { kind: "general" })
  assert.deepEqual(r("periodic"), { kind: "periodic" })
  assert.deepEqual(r("rent"), { kind: "rent" })
  assert.deepEqual(r("damages"), { kind: "damages" })
  assert.deepEqual(r("sale_goods_services", "legal_person", "legal_person"), { kind: "commercial" })
  assert.deepEqual(r("sale_goods_services", "legal_person", "individual"), { kind: "general" })
  assert.deepEqual(r("sale_goods_services", "individual", "not_stated"), { kind: "general" })
  assert.deepEqual(r("sale_goods_services", "legal_person", "not_stated"), { withheld: "party_status_not_stated" })
  assert.deepEqual(r("sale_goods_services"), { withheld: "party_status_not_stated" })
  // the five later kinds (2026-12-06)
  assert.deepEqual(r("periodic_right"), { kind: "periodic_right" })
  assert.deepEqual(r("criminal_damages"), { kind: "criminal_damages" })
  assert.deepEqual(r("court_established", "legal_person", "legal_person"), { kind: "court_established" })
  assert.deepEqual(r("insurance"), { kind: "insurance" })
  assert.deepEqual(r("telecom_subscription", "legal_person", "not_stated"), { kind: "utilities" })
  assert.deepEqual(r("utility_supply", "legal_person", "individual"), { kind: "utilities" })
  assert.deepEqual(r("utility_supply", "legal_person", "legal_person"), { kind: "commercial" })
  assert.deepEqual(r("utility_supply", "legal_person", "not_stated"), { withheld: "party_status_not_stated" })
})

test("a loan with a quote from the facts is general", () => {
  const r = parseClaimKind(ans({ claim: "loan", claim_basis: "pozajmio 8.000 evra" }), FACTS, "")
  assert.equal(r.kind, "general")
  assert.equal(r.basis, "pozajmio 8.000 evra")
  assert.equal(r.withheld, null)
})

test("a sale between two quoted businesses is commercial, with all deciding quotes", () => {
  const r = parseClaimKind(
    ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal", claimant: "legal_person", claimant_basis: "privredna društva", defendant: "legal_person", defendant_basis: "privredna društva" }),
    SALE,
    "",
  )
  assert.equal(r.kind, "commercial")
  assert.equal(r.basis, "isporučio građevinski materijal · privredna društva")
})

test("a sale with no party status is withheld, even if the model claims business without a quote", () => {
  assert.equal(parseClaimKind(ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal" }), NOSTATUS, "").withheld, "party_status_not_stated")
  const r = parseClaimKind(
    ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal", claimant: "legal_person", claimant_basis: "", defendant: "legal_person", defendant_basis: "Tužilac je privredno društvo" }),
    NOSTATUS,
    "",
  )
  assert.equal(r.kind, null)
  assert.equal(r.withheld, "party_status_not_stated")
  assert.deepEqual(r.report, { claim: "sale_goods_services", claimant: "not_stated", defendant: "not_stated" })
})

test("special is always withheld, even with good quotes", () => {
  const r = parseClaimKind(ans({ claim: "special", claim_basis: "pozajmio 8.000 evra", claimant: "individual", claimant_basis: "fizička lica" }), FACTS, "")
  assert.equal(r.kind, null)
  assert.equal(r.withheld, "outside_taxonomy")
})

test("the quote is matched ignoring case, quotes, whitespace and edge punctuation", () => {
  assert.equal(parseClaimKind(ans({ claim: "loan", claim_basis: "„POZAJMIO  8.000 evra.”" }), FACTS, "").kind, "general")
})

test("Cyrillic facts", () => {
  const r = parseClaimKind(
    ans({ claim: "sale_goods_services", claim_basis: "испоручену робу", claimant: "legal_person", claimant_basis: "привредна друштва", defendant: "legal_person", defendant_basis: "привредна друштва" }),
    CYR,
    "",
  )
  assert.equal(r.kind, "commercial")
})

test("the quote may come from the additional context", () => {
  assert.equal(parseClaimKind(ans({ claim: "rent", claim_basis: "neplaćena zakupnina" }), FACTS, "Radi se o tome da je neplaćena zakupnina za stan.").kind, "rent")
})

test("unclear, unknown categories and invalid JSON are withheld", () => {
  assert.equal(parseClaimKind(ans({ claim: "unclear" }), FACTS, "").withheld, "unclear")
  assert.equal(parseClaimKind(ans({ claim: "commercial", claim_basis: "pozajmio" }), FACTS, "").withheld, "unknown_kind")
  assert.equal(parseClaimKind("general", FACTS, "").withheld, "invalid_json")
  assert.equal(parseClaimKind("null", FACTS, "").withheld, "invalid_json")
})

test("a missing, trivial or invented claim quote is withheld", () => {
  assert.equal(parseClaimKind(ans({ claim: "loan" }), FACTS, "").withheld, "basis_missing")
  assert.equal(parseClaimKind(ans({ claim: "loan", claim_basis: " . " }), FACTS, "").withheld, "basis_missing")
  assert.equal(parseClaimKind(ans({ claim: "loan", claim_basis: "ugovor o zajmu" }), FACTS, "").withheld, "basis_not_in_facts")
})

test("the user prompt carries facts and, when present, context", () => {
  assert.equal(buildClaimKindUserPrompt(" a ", ""), "KEY FACTS:\na")
  assert.equal(buildClaimKindUserPrompt("a", "b"), "KEY FACTS:\na\n\nADDITIONAL CONTEXT:\nb")
})

const HEAT = "Toplana d.o.o. je tuženoj, fizičkom licu, isporučivala toplotnu energiju za njen stan. Računi za grejanje nisu plaćeni."

test("utility supply: the household quote is part of the basis; supply to a business is a sale", () => {
  const r = parseClaimKind(
    ans({ claim: "utility_supply", claim_basis: "isporučivala toplotnu energiju", claimant: "legal_person", claimant_basis: "Toplana d.o.o.", defendant: "individual", defendant_basis: "fizičkom licu" }),
    HEAT,
    "",
  )
  assert.equal(r.kind, "utilities")
  assert.equal(r.basis, "isporučivala toplotnu energiju · fizičkom licu")
  const noStatus = parseClaimKind(ans({ claim: "utility_supply", claim_basis: "isporučivala toplotnu energiju" }), HEAT, "")
  assert.equal(noStatus.kind, null)
  assert.equal(noStatus.withheld, "party_status_not_stated")
})

test("criminal-offence damages need a claim basis from the facts, like every kind but special", () => {
  const F = "Tuženi je pravosnažno osuđen za krivično delo teške telesne povrede nanete tužiocu 3.5.2017."
  assert.equal(parseClaimKind(ans({ claim: "criminal_damages", claim_basis: "osuđen za krivično delo" }), F, "").kind, "criminal_damages")
  assert.equal(parseClaimKind(ans({ claim: "criminal_damages", claim_basis: "" }), F, "").withheld, "basis_missing")
})

test("sale of goods or services: the commercial article's parties by act (decided 2026-12-07)", () => {
  const sale = (claimant: ClaimKindReport["claimant"], defendant: ClaimKindReport["defendant"], j: string) =>
    decideClaimKind({ claim: "sale_goods_services", claimant, defendant }, j)
  for (const j of ["serbia", "bih_rs", "bih_fbih", "montenegro", "bih_brcko"]) {
    // 374 / 383: "pravnih lica"
    assert.deepEqual(sale("legal_person", "legal_person", j), { kind: "commercial" }, j)
    assert.deepEqual(sale("legal_person", "sole_trader", j), { withheld: "sole_trader" }, j)
    assert.deepEqual(sale("sole_trader", "sole_trader", j), { withheld: "sole_trader" }, j)
    assert.deepEqual(sale("legal_person", "individual", j), { kind: "general" }, j)
    assert.deepEqual(sale("legal_person", "not_stated", j), { withheld: "party_status_not_stated" }, j)
  }
  // SLO 349 with OZ 13: business entities, sole traders included
  assert.deepEqual(sale("legal_person", "sole_trader", "slovenia"), { kind: "commercial" })
  assert.deepEqual(sale("sole_trader", "sole_trader", "slovenia"), { kind: "commercial" })
  assert.deepEqual(sale("legal_person", "individual", "slovenia"), { kind: "general" })
  assert.deepEqual(sale("legal_person", "not_stated", "slovenia"), { withheld: "party_status_not_stated" })
  // HR 228 names no parties: a natural person is not settled
  assert.deepEqual(sale("legal_person", "legal_person", "croatia"), { kind: "commercial" })
  assert.deepEqual(sale("legal_person", "sole_trader", "croatia"), { kind: "commercial" })
  assert.deepEqual(sale("legal_person", "individual", "croatia"), { withheld: "party_unsettled_hr" })
  assert.deepEqual(sale("individual", "individual", "croatia"), { withheld: "party_unsettled_hr" })
  // No jurisdiction: the strictest (BCS) reading
  assert.deepEqual(sale("legal_person", "sole_trader", null), { withheld: "sole_trader" })
  // Utility supply to a business goes the same way
  assert.deepEqual(decideClaimKind({ claim: "utility_supply", claimant: "legal_person", defendant: "sole_trader" }, "serbia"), { withheld: "sole_trader" })
  assert.deepEqual(decideClaimKind({ claim: "utility_supply", claimant: "legal_person", defendant: "sole_trader" }, "slovenia"), { kind: "commercial" })
})

test("parseClaimKind passes the jurisdiction to the decision", () => {
  const raw = ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal", claimant: "legal_person", claimant_basis: "privredna društva", defendant: "individual", defendant_basis: "fizičko lice" })
  const facts = "Tužitelj, privredna društva, isporučio građevinski materijal tuženiku, koji je fizičko lice."
  assert.equal(parseClaimKind(raw, facts, "", "serbia").kind, "general")
  assert.equal(parseClaimKind(raw, facts, "", "croatia").withheld, "party_unsettled_hr")
})

/* ---- start dates by role (2026-12-07) ---- */

const WORKS =
  "Tuženi je 15.11.2020. izvodio građevinske radove na susednoj parceli. Tužilac je 20.11.2020. primetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek 10.11.2025. veštačenjem je utvrđeno da je štetu prouzrokovao tuženi. Tužba je podneta 1.12.2026."
const FILED = { day: 1, month: 12, year: 2026 }
const withDates = (claim: string, dates: Record<string, { date: string; basis: string }>, claim_basis = "izvodio građevinske radove") =>
  JSON.stringify({ claim, claim_basis, claimant: "not_stated", claimant_basis: "", defendant: "not_stated", defendant_basis: "", dates })

test("dates: knowledge is the later of the two learned dates; the damage arose on its own date", () => {
  const r = parseClaimKind(
    withDates("damages", {
      due: { date: "", basis: "" },
      damage_known: { date: "20.11.2020", basis: "Tužilac je 20.11.2020. primetio pukotine" },
      tortfeasor_known: { date: "10.11.2025", basis: "Tek 10.11.2025. veštačenjem je utvrđeno" },
      damage_arose: { date: "15.11.2020", basis: "Tuženi je 15.11.2020. izvodio građevinske radove" },
    }),
    WORKS, "", "serbia", FILED,
  )
  assert.equal(r.kind, "damages")
  assert.deepEqual(r.dates, {
    knowledge: { date: "10.11.2025.", quotes: ["Tužilac je 20.11.2020. primetio pukotine", "Tek 10.11.2025. veštačenjem je utvrđeno"] },
    damageArose: { date: "15.11.2020.", quotes: ["Tuženi je 15.11.2020. izvodio građevinske radove"] },
  })
})

test("dates: dropped when the quote is not in the facts, does not state the date, or the date is after filing; knowledge needs both", () => {
  const r = parseClaimKind(
    withDates("damages", {
      damage_known: { date: "20.11.2020", basis: "Tužilac je 20.11.2020. primetio pukotine" },
      // no tortfeasor_known: the 3-year start is not established
      damage_arose: { date: "16.11.2020", basis: "Tuženi je 15.11.2020. izvodio građevinske radove" },
      due: { date: "1.1.2027", basis: "Tužba je podneta 1.12.2026" },
    }),
    WORKS, "", "serbia", FILED,
  )
  assert.deepEqual(r.dates, {})
  const invented = parseClaimKind(withDates("loan", { due: { date: "1.3.2015", basis: "rok za vraćanje bio je 1.3.2015." } }, "pozajmio 8.000 evra"), FACTS, "", "serbia", null)
  assert.deepEqual(invented.dates, {})
  const after = parseClaimKind(withDates("damages", { damage_arose: { date: "10.11.2025", basis: "Tek 10.11.2025. veštačenjem" } }), WORKS, "", "serbia", { day: 1, month: 1, year: 2025 })
  assert.deepEqual(after.dates, {})
})

test("dates: returned with a withheld kind, so a kind the user picks can use them", () => {
  const facts = "Tužilac je tuženom isporučio robu. Faktura je dospela na naplatu 1.6.2022. Tužba je podneta 15.10.2026."
  const r = parseClaimKind(withDates("sale_goods_services", { due: { date: "1.6.2022", basis: "Faktura je dospela na naplatu 1.6.2022." } }, "isporučio robu"), facts, "", "serbia", null)
  assert.equal(r.kind, null)
  assert.equal(r.withheld, "party_status_not_stated")
  assert.deepEqual(r.dates, { maturity: { date: "1.6.2022.", quotes: ["Faktura je dospela na naplatu 1.6.2022."] } })
})
