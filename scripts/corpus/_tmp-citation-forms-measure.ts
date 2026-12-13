/**
 * READ-ONLY. Measures what extractArticleReferences (lib/legalRag.ts) reads in the
 * rescued answers, per citation occurrence and per answer, and the invalid-citation
 * count from validateCitations on the answers that kept their retrieved sources.
 * Criteria: scripts/corpus/citation-reader-acceptance-2026-12-13.md
 *
 * Usage: RESCUE_DIR=<main checkout>/scripts/out tsx scripts/corpus/_tmp-citation-forms-measure.ts <label>
 * Reads only rescued-2026-12-13-* files. Writes citation-measure-<label>-2026-12-13.json into
 * RESCUE_DIR and never overwrites (a -vN suffix is added when the name exists).
 */
import fs from "fs"
import path from "path"
import dotenv from "dotenv"

const DIR = process.env.RESCUE_DIR ?? path.join(process.cwd(), "scripts", "out")
dotenv.config({ path: path.join(DIR, "..", "..", ".env.local"), quiet: true })
const label = process.argv[2] ?? "run"

type Answer = { jur: string; src: string; text: string; sources: any[] | null; mode: string | null }

const JUR = ["serbia", "croatia", "slovenia", "montenegro", "bih_rs", "bih_fbih", "bih_brcko"]
const lang = (j: string) => (j === "slovenia" ? "sl" : j === "croatia" ? "hr" : j === "serbia" ? "sr" : JUR.includes(j) ? "bcms" : "db_analyses")

function loadAnswers(): Answer[] {
  const deduped: { jur: string; text: string; file: string }[] = JSON.parse(fs.readFileSync(path.join(DIR, "rescued-2026-12-13-citation-inventory-answers-deduped-770.json"), "utf8"))
  // retrieved sources and answer mode, by answer text, from the rescued audit files
  const meta = new Map<string, { sources: any[]; mode: string | null }>()
  for (const f of fs.readdirSync(DIR).filter((f) => f.startsWith("rescued-2026-12-13-audit-answers--"))) {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"))
    for (const r of Array.isArray(d?.results) ? d.results : []) {
      const s = r?.rag?.sources
      // the four earliest runs stored sources without article_num: those cannot be validated
      const usable = Array.isArray(s) && s.length > 0 && s.every((x: any) => typeof x?.article_num === "string")
      if (typeof r?.content === "string" && usable && !meta.has(r.content)) meta.set(r.content, { sources: s, mode: r.rag.answerMode ?? null })
    }
  }
  const out: Answer[] = deduped.map((a) => ({ jur: a.jur, src: a.file, text: a.text, sources: meta.get(a.text)?.sources ?? null, mode: meta.get(a.text)?.mode ?? null }))
  const db: { jur: string; src: string; text: string }[] = JSON.parse(fs.readFileSync(path.join(DIR, "rescued-2026-12-13-citation-inventory-db-answers-44.json"), "utf8"))
  for (const a of db) out.push({ jur: a.jur, src: a.src, text: a.text, sources: null, mode: null })
  return out
}

// The wide net (same as the inventory): every word beginning čl / чл, the number after it
// (with a list or range) and the "N." right before it.
const NET = /(?<![\p{L}\p{N}])([čČ][lL]|[чЧ][лЛ])\p{L}*\.?/gu
const NUM = String.raw`\d+(?:\.\d+)*(?:\s?[\p{L}](?![\p{L}]))?\.?`
const AFTER = new RegExp(String.raw`^\s*(${NUM}(?:\s*(?:,|i|и|in|ili|или|ali|do|до|–|-|—|and|to)\s*${NUM})*)`, "u")
const BEFORE = /(?<![\p{L}\p{N}.])(\d+(?:\.\d+)*[\p{L}]?\.)\s*$/u
const nums = (x: string | null) => (x ?? "").match(/\d+(?:\.\d+)*(?:\s?\p{L}(?!\p{L}))?/gu) ?? []
const norm = (s: string) => s.replace(/\s/g, "").replace(/\.$/, "").toLowerCase()
const INFLECTED = /^(članu|člana|članom|členu|člena|члана|члану|чланом)\.?$/iu

async function main() {
  const { extractArticleReferences, validateCitations } = await import("../../lib/legalRag")
  const read = (t: string, expandRanges: boolean): string[] => (extractArticleReferences as any)(t, { expandRanges })
  const answers = loadAnswers()

  type Occ = { lang: string; word: string; form: string; span: string; ctx: string; written: string[]; isRange: boolean; inflected: boolean; numberFirst: boolean; readNoExp: string[]; readExp: string[] }
  const occ: Occ[] = []
  const perAnswer: { lang: string; src: string; noExp: string[]; exp: string[]; sources: boolean; invalidExp: string[] | null; invalidNoExp: string[] | null; validExp: boolean | null }[] = []
  for (const a of answers) {
    for (const m of a.text.matchAll(NET)) {
      const s = m.index!, e = s + m[0].length
      const pre = a.text.slice(Math.max(0, s - 14), s)
      const am = AFTER.exec(a.text.slice(e, e + 60))
      const bm = BEFORE.exec(pre)
      const spanStart = bm ? s - (pre.length - bm.index!) : s
      const spanEnd = am ? e + am[0].length : e
      const span = a.text.slice(spanStart, spanEnd)
      const shape = (x: string) => x.replace(/\d+/g, "N").replace(/\s+/g, " ").trim()
      const form = `${bm ? shape(bm[1]) + " " : ""}${m[0].toLowerCase()}${am ? " " + shape(am[1]) : ""}`
      occ.push({
        lang: lang(a.jur), word: m[0], form, span: span.replace(/\s+/g, " "),
        ctx: a.text.slice(Math.max(0, s - 40), Math.min(a.text.length, spanEnd + 40)).replace(/\s+/g, " "),
        written: [...nums(bm ? bm[1] : null), ...nums(am ? am[1] : null)].map(norm),
        isRange: !!am && /\d\s*[–—-]\s*\d/.test(am[1]),
        inflected: INFLECTED.test(m[0]),
        numberFirst: !!bm,
        readNoExp: read(span, false).map(norm),
        readExp: read(span, true).map(norm),
      })
    }
    const noExp = read(a.text, false), exp = read(a.text, true)
    let invalidExp: string[] | null = null, invalidNoExp: string[] | null = null, validExp: boolean | null = null
    if (a.sources) {
      const chunks = a.sources.map((s: any) => ({ id: "", jurisdiction: a.jur, law_name: s.law_name_local, law_name_local: s.law_name_local, law_category: "", article_num: s.article_num, paragraph_num: s.paragraph_num, text: s.text_preview, text_local: null, is_excerpt: s.is_excerpt, source_url: null, similarity: s.similarity }))
      const v = validateCitations(a.text, chunks as any, a.mode ?? undefined)
      invalidExp = v.invalidCitations
      validExp = v.valid
      // validation is per number: without range expansion = the same invalid numbers that the
      // non-expanding read also returns
      const ne = new Set(noExp)
      invalidNoExp = v.invalidCitations.filter((c: string) => ne.has(c))
    }
    perAnswer.push({ lang: lang(a.jur), src: a.src, noExp, exp, sources: !!a.sources, invalidExp, invalidNoExp, validExp })
  }

  // per-language tables: numbered citations only
  const tables: Record<string, any> = {}
  for (const o of occ.filter((o) => o.written.length)) {
    const t = (tables[o.lang] ??= { occurrences: 0, written: 0, seenNoExp: 0, seenExp: 0, rangeArticlesAdded: 0, inflectedWritten: 0, inflectedSeen: 0, rangeOcc: 0 })
    t.occurrences++
    t.written += o.written.length
    t.seenNoExp += o.written.filter((w) => o.readNoExp.includes(w)).length
    t.seenExp += o.written.filter((w) => o.readExp.includes(w)).length
    t.rangeArticlesAdded += o.readExp.filter((r) => !o.written.includes(r)).length
    if (o.isRange) t.rangeOcc++
    if (o.inflected) { t.inflectedWritten += o.written.length; t.inflectedSeen += o.written.filter((w) => o.readNoExp.includes(w)).length }
  }
  for (const t of Object.values(tables)) { t.missedNoExp = t.written - t.seenNoExp; t.missedExp = t.written - t.seenExp }

  const numberless = occ.filter((o) => !o.written.length)
  const withSources = perAnswer.filter((p) => p.sources)
  const invalid = {
    answersWithSources: withSources.length,
    invalidNumbersExp: withSources.reduce((s, p) => s + p.invalidExp!.length, 0),
    invalidNumbersNoExp: withSources.reduce((s, p) => s + p.invalidNoExp!.length, 0),
    answersWithInvalidExp: withSources.filter((p) => p.invalidExp!.length).length,
    answersWithInvalidNoExp: withSources.filter((p) => p.invalidNoExp!.length).length,
    answersValidExp: withSources.filter((p) => p.validExp).length,
    byLang: Object.fromEntries(["sr", "bcms", "hr", "sl"].map((l) => { const w = withSources.filter((p) => p.lang === l); return [l, { answers: w.length, invalidExp: w.reduce((s, p) => s + p.invalidExp!.length, 0), invalidNoExp: w.reduce((s, p) => s + p.invalidNoExp!.length, 0), valid: w.filter((p) => p.validExp).length }] })),
  }

  const result = { label, at: new Date().toISOString(), answers: answers.length, occurrences: occ.length, numberlessOccurrences: numberless.length, numberlessRead: numberless.filter((o) => o.readExp.length).length, tables, invalid, occ, perAnswer }
  let out = path.join(DIR, `citation-measure-${label}-2026-12-13.json`)
  for (let i = 2; fs.existsSync(out); i++) out = path.join(DIR, `citation-measure-${label}-2026-12-13-v${i}.json`)
  fs.writeFileSync(out, JSON.stringify(result), { flag: "wx" })
  console.log(JSON.stringify({ out: path.basename(out), answers: result.answers, occurrences: result.occurrences, numberless: result.numberlessOccurrences, numberlessRead: result.numberlessRead, tables, invalid }, null, 1))
}
main().catch((e) => { console.error(e); process.exit(1) })
