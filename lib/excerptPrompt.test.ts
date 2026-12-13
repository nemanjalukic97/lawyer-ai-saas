/**
 * Run: npx tsx --test lib/excerptPrompt.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import dotenv from "dotenv"
import type { LegalChunk, RagResult } from "./legalRag"

dotenv.config({ path: ".env.local" })

function chunk(fields: {
  law: string
  article: string
  paragraph?: string | null
  is_excerpt?: boolean
  text?: string
}): LegalChunk {
  const text = fields.text ?? "Tekst odredbe."
  return {
    id: "1",
    jurisdiction: "serbia",
    law_name: fields.law,
    law_name_local: fields.law,
    law_category: "labor",
    article_num: fields.article,
    paragraph_num: fields.paragraph ?? null,
    is_excerpt: fields.is_excerpt,
    text,
    text_local: text,
    source_url: null,
    similarity: 0.9,
  }
}

function rag(chunks: LegalChunk[]): RagResult {
  return {
    chunks,
    contextBlock: "",
    hasStrongMatch: true,
    topSimilarity: 0.9,
    confidence: "high",
  }
}

test("an excerpt chunk is labelled with the law and no article number", async () => {
  const { joinLegalChunksRaw } = await import("./legalRag")
  const raw = joinLegalChunksRaw([
    chunk({
      law: "СТРАТЕГИЈУ за социјално укључивање Рома и Ромкиња",
      article: "258",
      paragraph: "4",
      is_excerpt: true,
      text: "програме социјалног становања за Роме",
    }),
  ])
  assert.match(raw, /EXCERPT: no article number/)
  assert.doesNotMatch(raw, /ARTICLE:/)
  assert.doesNotMatch(raw, /258/)
  assert.doesNotMatch(raw, /§/)
})

test("a real article keeps its number", async () => {
  const { joinLegalChunksRaw } = await import("./legalRag")
  const raw = joinLegalChunksRaw([
    chunk({
      law: "ЗАКОН о раду",
      article: "2",
      paragraph: "1",
      is_excerpt: false,
      text: "Члан 2.\nОвај закон ступа на снагу.",
    }),
  ])
  assert.match(raw, /ARTICLE: 2 §1/)
  assert.doesNotMatch(raw, /EXCERPT:/)
})

test("extracted mode allows a law-name citation for an excerpt and forbids inventing a number", async () => {
  const { buildRagSystemPrompt } = await import("./legalRag")
  const withExcerpt = buildRagSystemPrompt(
    "base",
    rag([chunk({ law: "ZAKON O ADMINISTRATIVNIM TAKSAMA", article: "27", is_excerpt: true })]),
    "montenegro",
    "Serbian",
    "extracted",
  )
  assert.match(withExcerpt, /EXCERPT BLOCKS HAVE NO ARTICLE NUMBER/)
  assert.match(withExcerpt, /\(Law Name Local\)/)
  assert.match(withExcerpt, /Do not invent an article number/)
  assert.match(withExcerpt, /EXCERPT SOURCES/)

  const realOnly = buildRagSystemPrompt(
    "base",
    rag([chunk({ law: "ЗАКОН о раду", article: "2", is_excerpt: false })]),
    "serbia",
    "Serbian",
    "extracted",
  )
  assert.doesNotMatch(realOnly, /EXCERPT BLOCKS HAVE NO ARTICLE NUMBER/)
})

test("the detector matches Serbian citation forms", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("Члан 26"), ["26"])
  assert.deepEqual(extractArticleReferences("(Član 26, Zakon)"), ["26"])
  assert.deepEqual(extractArticleReferences("Člen 5"), ["5"])
  assert.deepEqual(extractArticleReferences("Čl. 5"), ["5"])
  assert.deepEqual(extractArticleReferences("Чл. 12"), ["12"])
  assert.deepEqual(extractArticleReferences("Article 5 and Art. 7"), ["5", "7"])
  assert.deepEqual(extractArticleReferences("Artikkel 3"), ["3"])
})

test("a Cyrillic number is rejected for an excerpt and accepted for a real article", async () => {
  const { validateCitations } = await import("./legalRag")
  const law = "ZAKON O ADMINISTRATIVNIM TAKSAMA"
  const excerpt = chunk({ law, article: "585", is_excerpt: true })
  const real = chunk({ law, article: "585", is_excerpt: false })
  const numbered = `(Члан 585, ${law})`

  const rejected = validateCitations(numbered, [excerpt], "extracted")
  assert.equal(rejected.valid, false)
  assert.deepEqual(rejected.invalidCitations, ["585"])

  const accepted = validateCitations(numbered, [real], "extracted")
  assert.equal(accepted.valid, true)
  assert.deepEqual(accepted.invalidCitations, [])

  const lawOnly = validateCitations(`(${law})`, [excerpt], "extracted")
  assert.equal(lawOnly.valid, true)
  assert.deepEqual(lawOnly.citedArticles, [])
})

test("a lettered article keeps its letter in every form a lawyer writes", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("(Članak 133.c, Zakon o parničnom postupku)"), ["133.c"])
  assert.deepEqual(extractArticleReferences("prema članku 133.c. ZPP-a"), ["133.c"])
  assert.deepEqual(extractArticleReferences("članka 331.b"), ["331.b"])
  assert.deepEqual(extractArticleReferences("čl. 133c"), ["133c"])
  assert.deepEqual(extractArticleReferences("Član 133.C"), ["133.C"])
  assert.deepEqual(extractArticleReferences("Article 133.c"), ["133.c"])
  assert.deepEqual(extractArticleReferences("Члан 180а"), ["180а"])
  assert.deepEqual(extractArticleReferences("(Članak 230, Zakon o obveznim odnosima)"), ["230"])
})

test("a dot and a space before a letter is not a lettered article", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("čl. 133. i 134."), ["133"])
  assert.deepEqual(extractArticleReferences("čl. 133. c"), ["133"])
  assert.deepEqual(extractArticleReferences("Član 10.2 dalje"), ["10"])
  assert.deepEqual(extractArticleReferences("Члан 12Стабилна вредност"), ["12"])
})

test("the inflected article word is read, as a whole word, with a number", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("Prema članu 376 Zakona o obligacionim odnosima"), ["376"])
  assert.deepEqual(extractArticleReferences("primeni člana 376 Zakona"), ["376"])
  assert.deepEqual(extractArticleReferences("u skladu sa članom 376 Zakona"), ["376"])
  assert.deepEqual(extractArticleReferences("u skladu sa Članom 320 Zakona o obveznim odnosima"), ["320"])
  assert.deepEqual(extractArticleReferences("Prema članu 371. Zakona"), ["371"])
  assert.deepEqual(extractArticleReferences("po členu 352 Obligacijskega zakonika"), ["352"])
  assert.deepEqual(extractArticleReferences("določbe člena 352 OZ"), ["352"])
  assert.deepEqual(extractArticleReferences("члану 26 Закона"), ["26"])
  assert.deepEqual(extractArticleReferences("из члана 26"), ["26"])
  assert.deepEqual(extractArticleReferences("са чланом 26"), ["26"])
  assert.deepEqual(extractArticleReferences("члана 180а"), ["180а"])
})

test("words that only begin like the article word, or carry no number, are not citations", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("između članova 3 društva"), [])
  assert.deepEqual(extractArticleReferences("među članovima 2 uprave"), [])
  assert.deepEqual(extractArticleReferences("zakonski članci 5 puta"), [])
  assert.deepEqual(extractArticleReferences("v pridobljenih členih 4"), [])
  assert.deepEqual(extractArticleReferences("odgovornosti svakog člana, što"), [])
  assert.deepEqual(extractArticleReferences("na član o zastarjelosti uklonjeni su"), [])
  assert.deepEqual(extractArticleReferences("primjena ovog člana je u skladu"), [])
  assert.deepEqual(extractArticleReferences("na člen o zastaranju"), [])
  assert.deepEqual(extractArticleReferences("sučlana 4"), [])
})

test("Slovenian number-first citations are read; dates and list numbers are not", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("352. člen Obligacijskega zakonika"), ["352"])
  assert.deepEqual(extractArticleReferences("v 352. členu OZ"), ["352"])
  assert.deepEqual(extractArticleReferences("na podlagi 352. člena"), ["352"])
  assert.deepEqual(extractArticleReferences("7.a člen ZPP"), ["7.a"])
  assert.deepEqual(extractArticleReferences("1. Člen 3 - Trajanje pogodbe"), ["3"])
  assert.deepEqual(extractArticleReferences("od 15.11.2022. člen"), [])
})

test("a range reads every article in it; without expansion only its first", async () => {
  const { extractArticleReferences } = await import("./legalRag")
  assert.deepEqual(extractArticleReferences("prekid zastarijevanja (čl. 387–393)"), ["387", "388", "389", "390", "391", "392", "393"])
  assert.deepEqual(extractArticleReferences("(čl. 387–393)", { expandRanges: false }), ["387"])
  assert.deepEqual(extractArticleReferences("čl. 240 - 242"), ["240", "241", "242"])
  assert.deepEqual(extractArticleReferences("čl. 240.—242."), ["240", "241", "242"])
  assert.deepEqual(extractArticleReferences("čl. 393–387"), ["393"])
  assert.deepEqual(extractArticleReferences("čl. 133c–135"), ["133c"])
  assert.deepEqual(extractArticleReferences("RIZIČNE KLAUZULE: 1. Član 3 - Trajanje ugovora"), ["3"])
})

test("133.c is not 133: the citation validates only against its own lettered row", async () => {
  const { validateCitations } = await import("./legalRag")
  const law = "Zakon o parničnom postupku"
  const bare = chunk({ law, article: "133", is_excerpt: false })
  const lettered = chunk({ law, article: "133c", is_excerpt: false })
  const answer = `(Članak 133.c, ${law})`

  const onlyBare = validateCitations(answer, [bare], "extracted")
  assert.equal(onlyBare.valid, false)
  assert.deepEqual(onlyBare.invalidCitations, ["133.c"])

  const withLettered = validateCitations(answer, [bare, lettered], "extracted")
  assert.equal(withLettered.valid, true)
  assert.deepEqual(withLettered.invalidCitations, [])

  const glued = validateCitations(`(čl. 133c, ${law})`, [lettered], "extracted")
  assert.equal(glued.valid, true)

  const bareCited = validateCitations(`(Članak 133, ${law})`, [lettered], "extracted")
  assert.equal(bareCited.valid, false)
})

test("a Cyrillic letter and its Latin transliteration compare equal", async () => {
  const { validateCitations } = await import("./legalRag")
  const law = "ЗАКОН о раду"
  const cyr = chunk({ law, article: "180в", is_excerpt: false })
  assert.equal(validateCitations(`(Član 180v, ${law})`, [cyr], "extracted").valid, true)
  assert.equal(validateCitations(`(Члан 180в, ${law})`, [cyr], "extracted").valid, true)
  assert.equal(validateCitations(`(Član 180b, ${law})`, [cyr], "extracted").valid, false)
  const lat = chunk({ law, article: "180a", is_excerpt: false })
  assert.equal(validateCitations(`(Члан 180а, ${law})`, [lat], "extracted").valid, true)
})
