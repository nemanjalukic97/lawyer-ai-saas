import test from "node:test"
import assert from "node:assert/strict"
import { buildClaimKindUserPrompt, parseClaimKind } from "./claimKindDerivation"

const FACTS = "Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Obe stranke su fizička lica."
const CYR = "Тужилац и тужени су привредна друштва. Фактура за испоручену робу није плаћена."

test("a kind with a quote from the facts is derived", () => {
  const r = parseClaimKind(JSON.stringify({ kind: "general", basis: "Obe stranke su fizička lica" }), FACTS, "")
  assert.deepEqual(r, { kind: "general", basis: "Obe stranke su fizička lica", withheld: null })
})

test("the quote is matched ignoring case, quotes, whitespace and edge punctuation", () => {
  const r = parseClaimKind(JSON.stringify({ kind: "general", basis: "„obe  stranke su FIZIČKA lica.”" }), FACTS, "")
  assert.equal(r.kind, "general")
})

test("Cyrillic facts", () => {
  const r = parseClaimKind(JSON.stringify({ kind: "commercial", basis: "Тужилац и тужени су привредна друштва" }), CYR, "")
  assert.equal(r.kind, "commercial")
})

test("the quote may come from the additional context", () => {
  const r = parseClaimKind(JSON.stringify({ kind: "rent", basis: "neplaćena zakupnina" }), FACTS, "Radi se o neplaćenoj zakupnini, tj. neplaćena zakupnina za stan.")
  assert.equal(r.kind, "rent")
})

test("unclear is withheld", () => {
  assert.deepEqual(parseClaimKind(JSON.stringify({ kind: "unclear", basis: "" }), FACTS, ""), { kind: null, basis: null, withheld: "unclear" })
})

test("an unknown kind is withheld", () => {
  assert.equal(parseClaimKind(JSON.stringify({ kind: "contract", basis: "pozajmio" }), FACTS, "").withheld, "unknown_kind")
})

test("invalid JSON is withheld", () => {
  assert.equal(parseClaimKind("general", FACTS, "").withheld, "invalid_json")
  assert.equal(parseClaimKind("null", FACTS, "").withheld, "invalid_json")
})

test("a missing or trivial quote is withheld", () => {
  assert.equal(parseClaimKind(JSON.stringify({ kind: "general" }), FACTS, "").withheld, "basis_missing")
  assert.equal(parseClaimKind(JSON.stringify({ kind: "general", basis: " . " }), FACTS, "").withheld, "basis_missing")
})

test("a quote the facts do not contain is withheld", () => {
  const r = parseClaimKind(JSON.stringify({ kind: "commercial", basis: "obe stranke su privredna društva" }), FACTS, "")
  assert.deepEqual(r, { kind: null, basis: null, withheld: "basis_not_in_facts" })
})

test("the user prompt carries facts and, when present, context", () => {
  assert.equal(buildClaimKindUserPrompt(" a ", ""), "KEY FACTS:\na")
  assert.equal(buildClaimKindUserPrompt("a", "b"), "KEY FACTS:\na\n\nADDITIONAL CONTEXT:\nb")
})
