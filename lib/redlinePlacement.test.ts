import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

import {
  applyRedline,
  findInsertionPoint,
  locate,
  readChange,
  REPEATED_TEXT_BOUND,
  type RedlineChange,
  type Segment,
} from "./redlinePlacement"
import { MESSAGES } from "./i18n/messages"
import { readMessage } from "./i18n/translate"
import type { LanguageCode } from "./i18n/types"

const TERM = "Rok plaćanja je 30 dana."
const LEASE = "Predmet je zakup poslovnog prostora."
const CONTRACT = [
  `Član 1.\n${TERM}`,
  `Član 2.\n${LEASE}`,
  `Član 3.\n${TERM}`,
  "Član 4.\nUgovor stupa na snagu potpisom.",
].join("\n\n")

let n = 0
function change(c: Partial<RedlineChange> & Pick<RedlineChange, "type">): RedlineChange {
  return { id: `c${n++}`, original: "", suggested: "", reason: "", accepted: true, position: 0, ...c }
}

/** What the page shows once undecided changes are left out. */
function previewText(segments: Segment[]): string {
  return segments
    .filter((s) => !(s.kind === "addition" && s.state === "pending"))
    .map((s) => s.text)
    .join("")
}

test("a repeated clause is changed in the article the position points at", () => {
  const { finalText, unplaced } = applyRedline(CONTRACT, [
    change({
      type: "replacement",
      original: TERM,
      suggested: "Rok plaćanja je 15 dana.",
      position: CONTRACT.lastIndexOf(TERM) - 1,
    }),
  ])
  const second = CONTRACT.lastIndexOf(TERM)
  assert.equal(finalText, CONTRACT.slice(0, second) + CONTRACT.slice(second).replace("30", "15"))
  assert.deepEqual(unplaced, [])
})

test("both occurrences can be changed, each to its own text", () => {
  const { finalText } = applyRedline(CONTRACT, [
    change({ type: "replacement", original: TERM, suggested: "TREĆI", position: CONTRACT.lastIndexOf(TERM) }),
    change({ type: "replacement", original: TERM, suggested: "PRVI", position: CONTRACT.indexOf(TERM) }),
  ])
  assert.ok(finalText.includes("Član 1.\nPRVI"))
  assert.ok(finalText.includes("Član 3.\nTREĆI"))
})

test("a repeated text is matched only within the bound, a single one from anywhere", () => {
  const first = CONTRACT.indexOf(TERM)
  const second = CONTRACT.lastIndexOf(TERM)
  assert.equal(locate(CONTRACT, TERM, second - REPEATED_TEXT_BOUND), second)
  assert.equal(locate(CONTRACT, TERM, second + REPEATED_TEXT_BOUND), second)
  assert.equal(locate(CONTRACT, TERM, second - REPEATED_TEXT_BOUND - 1), "ambiguous")
  assert.equal(locate(CONTRACT, TERM, first + REPEATED_TEXT_BOUND + 1), "ambiguous")
  assert.equal(locate(CONTRACT, TERM, -1), "ambiguous")
  assert.equal(locate(CONTRACT, TERM, 0), "ambiguous", "0 is no evidence for a clause near the top")
  assert.equal(locate("ab--ab", "ab", 0), 0)
  assert.equal(locate("ab--ab", "ab", 2), "ambiguous", "two within the bound")
  assert.equal(locate(CONTRACT, LEASE, 9999), CONTRACT.indexOf(LEASE))
  assert.equal(locate(CONTRACT, "Ovoga nema.", 0), "notFound")
})

test("a repeated clause the position does not settle is listed, before and after accepting", () => {
  for (const accepted of [null, true]) {
    const c = change({ type: "replacement", original: TERM, suggested: "X", position: 70, accepted })
    const { finalText, segments, unplaced } = applyRedline(CONTRACT, [c])
    assert.equal(finalText, CONTRACT)
    assert.deepEqual(segments, [{ kind: "text", text: CONTRACT }])
    assert.deepEqual(unplaced, [{ change: c, reason: "ambiguous" }])
  }
})

test("an addition at the start of the contract is listed, before and after accepting", () => {
  for (const accepted of [null, true]) {
    const c = change({ type: "addition", suggested: "Novo.", position: 0, accepted })
    const { finalText, unplaced } = applyRedline(CONTRACT, [c])
    assert.equal(finalText, CONTRACT)
    assert.deepEqual(unplaced, [{ change: c, reason: "atStart" }])
  }
  const rejected = change({ type: "addition", suggested: "Novo.", position: 0, accepted: false })
  assert.deepEqual(applyRedline(CONTRACT, [rejected]).unplaced, [])
})

test("no item of the model's answer that holds text is dropped", () => {
  const read = (raw: unknown) => readChange(raw, () => "new")
  assert.equal(read({ type: "addition", suggested: "N", position: 0 })?.position, 0)
  for (const position of [undefined, null, "", "abc", Infinity]) {
    assert.equal(read({ type: "addition", suggested: "N", position })?.position, -1)
  }
  assert.equal(read({ type: "deletion", original: "O", position: "12" })?.position, 12)
  assert.equal(read({ type: "insertion", suggested: "N", position: 5 })?.type, "addition")
  assert.equal(read({ original: "O", suggested: "N", position: 5 })?.type, "replacement")
  assert.equal(read({ original: "O", position: 5 })?.type, "deletion")
  assert.equal(read({ type: "addition", reason: "r", position: 5 }), null)
  assert.equal(read("x"), null)
})

for (const [name, suggested] of [
  ["longer", "Predmet je zakup prostora. ".repeat(20).trim()],
  ["shorter", "Zakup."],
]) {
  test(`an addition keeps its place after a ${name} replacement before it`, () => {
    const { finalText } = applyRedline(CONTRACT, [
      change({ type: "replacement", original: LEASE, suggested, position: CONTRACT.indexOf(LEASE) }),
      change({ type: "addition", suggested: "Član 3a.\nNovo.", position: CONTRACT.indexOf("\n\nČlan 4") }),
    ])
    assert.equal(
      finalText,
      CONTRACT.replace(LEASE, suggested).replace("Član 4.", "Član 3a.\nNovo.\n\nČlan 4.")
    )
  })
}

test("several additions each stand in their own place, as their own paragraph", () => {
  const { finalText } = applyRedline(CONTRACT, [
    change({ type: "addition", suggested: "Na kraju.", position: CONTRACT.length }),
    change({ type: "addition", suggested: "Posle 2.", position: CONTRACT.indexOf("\n\nČlan 3") }),
    change({ type: "addition", suggested: `Posle 1. ${"Duga odredba. ".repeat(20)}`, position: CONTRACT.indexOf("\n\nČlan 2") }),
    change({ type: "addition", suggested: "Posle 2, druga.", position: CONTRACT.indexOf("\n\nČlan 3") }),
  ])
  assert.deepEqual(
    finalText.split("\n\n").map((p) => p.slice(0, 15)),
    [
      "Član 1.\nRok pla",
      "Posle 1. Duga o",
      "Član 2.\nPredmet",
      "Posle 2.",
      "Posle 2, druga.",
      "Član 3.\nRok pla",
      "Član 4.\nUgovor ",
      "Na kraju.",
    ]
  )
})

test("an addition is placed the same from any index in the paragraph break", () => {
  const breakAt = CONTRACT.indexOf("\n\nČlan 2")
  for (const position of [breakAt, breakAt + 1, breakAt + 2]) {
    assert.equal(findInsertionPoint(CONTRACT, position), breakAt + 2)
  }
})

test("in running text an addition goes after the sentence and never splits a word", () => {
  const text = "Prva rečenica. Druga rečenica."
  const add = (position: number) =>
    applyRedline(text, [change({ type: "addition", suggested: "Nova.", position })]).finalText
  assert.equal(add(3), "Prva rečenica. Nova. Druga rečenica.")
  assert.equal(add(18), "Prva rečenica. Druga rečenica.\n\nNova.")
  const words = "zakupodavac ".repeat(60)
  assert.equal(findInsertionPoint(words, 3), "zakupodavac".length)
})

test("an addition inside a replaced or deleted passage goes after it", () => {
  const position = CONTRACT.indexOf(LEASE) + 3
  const added = change({ type: "addition", suggested: "Novo.", position })
  const article = `Član 2.\n${LEASE}\n\nČlan 3.\n${TERM}`
  const { finalText } = applyRedline(CONTRACT, [
    added,
    change({ type: "deletion", original: article, position: CONTRACT.indexOf(article) }),
  ])
  assert.ok(!finalText.includes("Član 3."))
  assert.ok(finalText.includes("\n\nNovo.\n\nČlan 4."))
})

test("an accepted change that cannot be placed is reported, and the rest is applied", () => {
  const missing = change({ type: "deletion", original: "Ovoga nema.", position: 5 })
  const first = change({ type: "replacement", original: LEASE, suggested: "Zakup.", position: 40 })
  const overlapping = change({ type: "deletion", original: "zakup poslovnog", position: 50 })
  const nothing = change({ type: "addition", suggested: "  ", position: 50 })
  const negative = change({ type: "addition", suggested: "Novo.", position: -1 })
  const { finalText, unplaced } = applyRedline(CONTRACT, [missing, first, overlapping, nothing, negative])
  assert.equal(finalText, CONTRACT.replace(LEASE, "Zakup."))
  assert.deepEqual(
    unplaced.map((u) => [u.change.id, u.reason]),
    [
      [missing.id, "notFound"],
      [overlapping.id, "overlap"],
      [nothing.id, "invalid"],
      [negative.id, "invalid"],
    ]
  )
})

test("a rejected or undecided change does not block an accepted one", () => {
  for (const accepted of [false, null]) {
    const { finalText, unplaced } = applyRedline(CONTRACT, [
      change({ type: "deletion", original: LEASE, accepted, position: 40 }),
      change({ type: "deletion", original: "Ovoga nema.", accepted: false, position: 40 }),
      change({ type: "replacement", original: LEASE, suggested: "Zakup.", position: 40 }),
    ])
    assert.equal(finalText, CONTRACT.replace(LEASE, "Zakup."))
    assert.deepEqual(unplaced, [])
  }
})

test("preview and download agree, and only accepted changes affect the download", () => {
  let seed = 1
  const rand = (max: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % max
  }
  const types = ["addition", "deletion", "replacement"] as const
  for (let run = 0; run < 3000; run++) {
    const changes = Array.from({ length: 1 + rand(7) }, (_, i) => {
      const start = rand(CONTRACT.length)
      return change({
        type: types[rand(3)],
        original: rand(8) ? CONTRACT.slice(start, start + 1 + rand(60)) : "Ovoga nema.",
        suggested: `<${i}>`,
        position: Math.max(0, start + rand(31) - 15),
        accepted: [true, true, false, null][rand(4)],
      })
    })
    const { segments, finalText, unplaced } = applyRedline(CONTRACT, changes)
    assert.equal(previewText(segments), finalText)

    const acceptedOnly = changes.filter((c) => c.accepted === true)
    assert.equal(applyRedline(CONTRACT, acceptedOnly).finalText, finalText)

    // Nothing is lost silently: every accepted new text is in the download or reported.
    const reported = new Set(unplaced.map((u) => u.change))
    for (const c of acceptedOnly) {
      if (c.type !== "deletion") assert.equal(finalText.includes(c.suggested), !reported.has(c))
    }

    // With everything undecided or rejected the contract comes back untouched.
    const undecided = changes.map((c) => ({ ...c, accepted: c.accepted ? null : c.accepted }))
    const untouched = applyRedline(CONTRACT, undecided)
    assert.equal(untouched.finalText, CONTRACT)
    assert.equal(
      untouched.segments.filter((s) => s.kind !== "addition").map((s) => s.text).join(""),
      CONTRACT
    )
  }
})

test("the page takes the preview, the download and the notice from this one result", () => {
  const page = fs.readFileSync("app/(app)/dashboard/redline/RedlinePageClient.tsx", "utf8")
  assert.equal(page.match(/applyRedline\(/g)?.length, 1)
  assert.match(page, /docxFromText\(finalizedText\)/)
  assert.match(page, /redlined_content: finalizedText/)
  assert.equal(page.match(/<UnplacedNotice unplaced=\{unplaced\}/g)?.length, 2)
  assert.doesNotMatch(page, /originalText\.indexOf/)
  assert.doesNotMatch(page, /position === 0/)
  assert.match(page, /arr = parsed\n|arr = parsed\r\n/)
})

test("the notice has its text in all six catalogues", () => {
  const langs = Object.keys(MESSAGES) as LanguageCode[]
  assert.equal(langs.length, 6)
  for (const lang of langs) {
    for (const key of ["title", "body", "notFound", "ambiguous", "atStart", "overlap", "invalid", "original", "suggested"]) {
      const text = readMessage(MESSAGES[lang], `redline.unplaced.${key}`)
      assert.ok(text, `${lang}: ${key}`)
      if (key === "title") assert.match(text, /\{count\}/)
    }
  }
})
