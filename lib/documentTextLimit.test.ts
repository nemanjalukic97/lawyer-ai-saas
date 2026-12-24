import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

import {
  DOCUMENT_TEXT_LIMIT,
  exceedsDocumentTextLimit,
  formatCharacterCount,
  partialDocumentNote,
  textToAnalyze,
} from "./documentTextLimit"

test("the limit itself is accepted, one character more is not", () => {
  assert.equal(exceedsDocumentTextLimit(DOCUMENT_TEXT_LIMIT), false)
  assert.equal(exceedsDocumentTextLimit(DOCUMENT_TEXT_LIMIT + 1), true)
})

test("the text sent is a prefix of the lawyer's text, with nothing added", () => {
  const long = "Član 1. ".repeat(5000)
  assert.equal(textToAnalyze(long), long.slice(0, 12000))
  assert.equal(textToAnalyze("kratko"), "kratko")
})

test("the model is told about a partial document, and only then", () => {
  assert.equal(partialDocumentNote(DOCUMENT_TEXT_LIMIT), "")
  assert.match(partialDocumentNote(43970), /first 12000 of 43970 characters/)
})

test("counts are written the way the language writes them", () => {
  assert.equal(formatCharacterCount(43970, "sr"), "43.970")
  assert.equal(formatCharacterCount(43970, "en"), "43,970")
  assert.equal(formatCharacterCount(999, "sl"), "999")
})

test("neither page can write a truncation sentence into the document text", () => {
  for (const file of [
    "app/(app)/dashboard/analyze/DocumentAnalysisPage.tsx",
    "app/(app)/dashboard/redline/RedlinePageClient.tsx",
  ]) {
    assert.doesNotMatch(fs.readFileSync(file, "utf8"), /truncated for AI/i, file)
  }
})
