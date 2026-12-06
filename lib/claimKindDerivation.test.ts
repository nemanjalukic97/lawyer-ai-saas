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
  assert.deepEqual(r("special", "business", "business"), { withheld: "outside_taxonomy" })
  assert.deepEqual(r("unclear"), { withheld: "unclear" })
  assert.deepEqual(r("loan", "business", "business"), { kind: "general" })
  assert.deepEqual(r("other_debt"), { kind: "general" })
  assert.deepEqual(r("periodic"), { kind: "periodic" })
  assert.deepEqual(r("rent"), { kind: "rent" })
  assert.deepEqual(r("damages"), { kind: "damages" })
  assert.deepEqual(r("sale_goods_services", "business", "business"), { kind: "commercial" })
  assert.deepEqual(r("sale_goods_services", "business", "individual"), { kind: "general" })
  assert.deepEqual(r("sale_goods_services", "individual", "not_stated"), { kind: "general" })
  assert.deepEqual(r("sale_goods_services", "business", "not_stated"), { withheld: "party_status_not_stated" })
  assert.deepEqual(r("sale_goods_services"), { withheld: "party_status_not_stated" })
  // the five later kinds (2026-12-06)
  assert.deepEqual(r("periodic_right"), { kind: "periodic_right" })
  assert.deepEqual(r("criminal_damages"), { kind: "criminal_damages" })
  assert.deepEqual(r("court_established", "business", "business"), { kind: "court_established" })
  assert.deepEqual(r("insurance"), { kind: "insurance" })
  assert.deepEqual(r("telecom_subscription", "business", "not_stated"), { kind: "utilities" })
  assert.deepEqual(r("utility_supply", "business", "individual"), { kind: "utilities" })
  assert.deepEqual(r("utility_supply", "business", "business"), { kind: "commercial" })
  assert.deepEqual(r("utility_supply", "business", "not_stated"), { withheld: "party_status_not_stated" })
})

test("a loan with a quote from the facts is general", () => {
  const r = parseClaimKind(ans({ claim: "loan", claim_basis: "pozajmio 8.000 evra" }), FACTS, "")
  assert.equal(r.kind, "general")
  assert.equal(r.basis, "pozajmio 8.000 evra")
  assert.equal(r.withheld, null)
})

test("a sale between two quoted businesses is commercial, with all deciding quotes", () => {
  const r = parseClaimKind(
    ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal", claimant: "business", claimant_basis: "privredna društva", defendant: "business", defendant_basis: "privredna društva" }),
    SALE,
    "",
  )
  assert.equal(r.kind, "commercial")
  assert.equal(r.basis, "isporučio građevinski materijal · privredna društva")
})

test("a sale with no party status is withheld, even if the model claims business without a quote", () => {
  assert.equal(parseClaimKind(ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal" }), NOSTATUS, "").withheld, "party_status_not_stated")
  const r = parseClaimKind(
    ans({ claim: "sale_goods_services", claim_basis: "isporučio građevinski materijal", claimant: "business", claimant_basis: "", defendant: "business", defendant_basis: "Tužilac je privredno društvo" }),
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
    ans({ claim: "sale_goods_services", claim_basis: "испоручену робу", claimant: "business", claimant_basis: "привредна друштва", defendant: "business", defendant_basis: "привредна друштва" }),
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
    ans({ claim: "utility_supply", claim_basis: "isporučivala toplotnu energiju", claimant: "business", claimant_basis: "Toplana d.o.o.", defendant: "individual", defendant_basis: "fizičkom licu" }),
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
