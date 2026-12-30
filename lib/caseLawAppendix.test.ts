/**
 * Rulings listed under a generated document stay with the lawyer: on screen, in the saved copy and in
 * a file of their own, never in the DOCX or PDF that goes to the other side.
 * Run: npx tsx --test lib/caseLawAppendix.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { Packer } from "docx"
import JSZip from "jszip"

import type { CaseLawSource } from "../types/rag"
import type { StoredContractDocument } from "./contractDocument"
import { readStoredContract } from "./contractGeneration"
import { buildCaseLawDocx, buildContractDocx, renderContractHtmlFragment, renderContractPlainText, renderContractPrintHtml } from "./contractRender"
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
/** Every part of the file, so nothing can hide in a header, a comment or the properties. */
async function parts(d: ReturnType<typeof buildContractDocx>): Promise<string> {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(d))
  return (await Promise.all(Object.values(zip.files).filter((f) => !f.dir).map((f) => f.async("string")))).join("\n")
}

test("only rulings similar enough, five at most, none means no list", () => {
  assert.equal(buildCaseLawAppendix([ruling(1, 0.24)], words), null)
  const a = buildCaseLawAppendix([ruling(0, 0.1), ...[1, 2, 3, 4, 5, 6].map((n) => ruling(n, 0.5))], words)
  assert.equal(a?.cases.length, 5)
  assert.equal(a?.basedOn, "Na osnovu 5 presuda.")
})

const saved = () =>
  readStoredContract(JSON.parse(JSON.stringify({ ...base, caseLaw: buildCaseLawAppendix([ruling(7, 0.6)], words) })))!

test("the document's DOCX and print page carry nothing of the list", async () => {
  const d = saved()
  assert.ok(d.caseLaw)
  for (const out of [await parts(buildContractDocx(d)), renderContractPrintHtml(d, "x")]) {
    assert.match(out, /Prodavac/)
    assert.doesNotMatch(out, /Rev-7|Vrhovni sud|nezakonit|sudska praksa|Nije dio dokumenta|Na osnovu/i)
  }
  assert.equal(renderContractPrintHtml(d, "x"), renderContractPrintHtml(base, "x"))
})

test("the list is in its own file and in the saved copy, quoted as it is", async () => {
  const d = saved()
  const own = await parts(buildCaseLawDocx(d.caseLaw!))
  assert.doesNotMatch(own, /Prodavac/)
  for (const out of [own, renderContractHtmlFragment(d), renderContractPlainText(d)]) {
    assert.match(out, /Rev-7\/2023 \| 15\.03\.2023/)
    // The contract's placeholders must not be filled into a ruling.
    assert.match(out, /Otkaz \{\{amount\}\} je/)
  }
  assert.doesNotMatch(renderContractHtmlFragment(d), /<FBiH>/)
})

test("a document without rulings has no list anywhere", () => {
  for (const d of [base, readStoredContract(base)!]) {
    assert.doesNotMatch(renderContractHtmlFragment(d), /cd-caselaw/)
    assert.doesNotMatch(renderContractPlainText(d), /---/)
  }
})
