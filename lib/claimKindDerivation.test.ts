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
