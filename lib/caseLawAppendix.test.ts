/**
 * Rulings listed under a generated document must be in the downloads and in the saved copy.
 * Run: npx tsx --test lib/caseLawAppendix.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { Packer } from "docx"
import JSZip from "jszip"

import type { CaseLawSource } from "../types/rag"
import type { StoredContractDocument } from "./contractDocument"
import { readStoredContract } from "./contractGeneration"
import { buildContractDocx, renderContractHtmlFragment, renderContractPlainText, renderContractPrintHtml } from "./contractRender"
import { buildCaseLawAppendix } from "./formatCaseLawAppendix"

const ruling = (n: number, similarity: number): CaseLawSource => ({
  court: "Vrhovni sud <FBiH>", case_number: `Rev-${n}/2023`, decision_date: "2023-03-15", legal_question: "",
  court_position: "Otkaz {{amount}} je nezakonit.", reasoning: "", headnote: null, outcome: null, keywords: null,
  related_articles: null, similarity,
})
const words = { title: "Relevantna sudska praksa", note: "Nije dio dokumenta.", basedOn: "Na osnovu {count} presuda." }
const base: StoredContractDocument = {
  version: 1, language: "bs", amounts: { amount: "800,00 KM" }, dates: {}, courtVenue: null,
  document: {
    documentNumber: null, place: "Bijeljina", date: "1. 1. 2027.", legalBasis: null, title: "Ugovor",
    parties: [{ name: "A", address: "B", role: "Prodavac", identifiers: [] }], recital: null,
    articles: [{ number: 1, rubrika: "Predmet", body: "Tekst." }], closing: null,
    signatories: [{ role: "Prodavac", name: "A" }],
  } as unknown as StoredContractDocument["document"],
}
const xml = async (d: StoredContractDocument) =>
  (await JSZip.loadAsync(await Packer.toBuffer(buildContractDocx(d)))).file("word/document.xml")!.async("string")

test("only rulings similar enough, five at most, none means no list", () => {
  assert.equal(buildCaseLawAppendix([ruling(1, 0.24)], words), null)
  const a = buildCaseLawAppendix([ruling(0, 0.1), ...[1, 2, 3, 4, 5, 6].map((n) => ruling(n, 0.5))], words)
  assert.equal(a?.cases.length, 5)
  assert.equal(a?.basedOn, "Na osnovu 5 presuda.")
})

test("the list is in the DOCX, the print page, the saved text, and survives saving", async () => {
  const saved = readStoredContract(JSON.parse(JSON.stringify({ ...base, caseLaw: buildCaseLawAppendix([ruling(7, 0.6)], words) })))!
  const docx = await xml(saved)
  for (const out of [docx, renderContractPrintHtml(saved, "x"), renderContractHtmlFragment(saved), renderContractPlainText(saved)]) {
    assert.match(out, /Rev-7\/2023 \| 15\.03\.2023/)
    assert.match(out, /Nije dio dokumenta\./)
    // A ruling is quoted as it is: the contract's placeholders must not be filled into it.
    assert.match(out, /Otkaz \{\{amount\}\} je/)
    assert.ok(out.indexOf("Rev-7/2023") > out.lastIndexOf("Prodavac"), "after the signatures")
  }
  assert.match(docx, /<w:pageBreakBefore\/>/)
  assert.doesNotMatch(renderContractHtmlFragment(saved), /<FBiH>/)
})

test("a document without rulings is unchanged", async () => {
  for (const d of [base, readStoredContract(base)!]) {
    assert.doesNotMatch(await xml(d), /pageBreakBefore/)
    assert.doesNotMatch(renderContractHtmlFragment(d), /cd-caselaw/)
    assert.doesNotMatch(renderContractPlainText(d), /---/)
  }
})
