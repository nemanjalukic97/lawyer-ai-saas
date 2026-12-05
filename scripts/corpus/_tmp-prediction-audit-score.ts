/**
 * READ-ONLY. Scores the prediction audit answers.
 * Inputs: scripts/out/prediction-audit-cases-2026-12-02.json, scripts/out/prediction-audit-results-2026-12-02.json
 * Output: scripts/out/prediction-audit-scored-2026-12-02.json (refuses to overwrite)
 *
 * Per answer:
 *  - limitationSentences: sentences about limitation / time passed, for a human read against the truth
 *  - citations: every "(Član|Članak|Člen|Члан N, Law)" with the periods asserted in the same sentence,
 *    the stored text of that article (jurisdiction + article number + the retrieved law whose name the
 *    citation matches, else that jurisdiction's obligations act), and whether the article states that period:
 *      agree     the asserted period appears as a period in the article
 *      disagree  the article states periods, none equal to the asserted one
 *      no_period the article states no period at all
 *      not_found no stored article for that law and number
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

dotenv.config({ path: path.join(process.env.ENV_DIR!, ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")

const NUM: Array<[RegExp, number]> = [
  [/^(jedn\w*|једн\w*|eno|enem|enega|godinu|годину|leto)$/i, 1],
  [/^(dv\w*|дв\w*)$/i, 2],
  [/^(tri|triju|treh|три|трију)$/i, 3],
  [/^(pet|petih|пет)$/i, 5],
  [/^(deset|desetih|десет)$/i, 10],
  [/^(dvadeset|dvajsetih|двадесет)$/i, 20],
]
const UNIT_Y = /^(godin\w*|годин\w*|let|leta|letih|letu|leti)$/i
const UNIT_M = /^(mesec\w*|mjesec\w*|месец\w*|мјесец\w*)$/i

export type Period = { value: number; unit: "year" | "month"; surface: string }
/** Periods written as "<number> <unit>", "<number>-godišnji", "godinu dana". Digits or words. */
export function periods(text: string): Period[] {
  const out: Period[] = []
  const t = text.replace(/\*/g, "")
  const toks = [...t.matchAll(/[\p{L}\d]+(?:[.,]\d+)?/gu)].map((m) => ({ w: m[0], at: m.index! }))
  for (let i = 1; i < toks.length; i++) {
    const unit = UNIT_Y.test(toks[i]!.w) ? "year" : UNIT_M.test(toks[i]!.w) ? "month" : null
    if (!unit) continue
    const prev = toks[i - 1]!.w
    let v: number | null = /^\d+$/.test(prev) ? Number(prev) : null
    if (v == null) for (const [re, n] of NUM) if (re.test(prev)) v = n
    if (v == null || v > 60) continue
    // "1.6.2022. godine" is a date: skip a number that ends a dotted date
    const before = t.slice(Math.max(0, toks[i - 1]!.at - 1), toks[i - 1]!.at)
    if (/^\d+$/.test(prev) && before === ".") continue
    out.push({ value: v, unit, surface: t.slice(toks[i - 1]!.at, toks[i]!.at + toks[i]!.w.length) })
  }
  for (const m of t.matchAll(/(\p{L}+)(godišnj|годишњ|letn)\w*/gu)) {
    for (const [re, n] of NUM) if (re.test(m[1]!.replace(/o$/, ""))) out.push({ value: n, unit: "year", surface: m[0] })
  }
  for (const m of t.matchAll(/(pet|tri|deset|dvo|jedno|пет|три|десет|двo)godišnj|(pet|tri|deset)letn/giu)) void m
  return out
}

const sentences = (t: string) => t.split(/(?<=[.!?])\s+(?=[A-ZČĆŠĐŽА-Я(\-•])|\n+/u).map((s) => s.trim()).filter(Boolean)
const CITE = /\(?\s*(?:Član|Članak|Člen|Člena|Члан|čl\.)\s*(\d{1,4}[a-zа-я]?)\.?(?:\s*(?:st\.|stav|stavak|odstavek|став)\s*\d+\.?)?\s*,\s*([^)\n]{3,120})\)?/giu
const CITE_SLO = /\(?\s*(\d{1,4}[a-z]?)\.\s*člen\w*\s*,?\s*([^)\n]{3,120})\)?/giu

const fold = (s: string) =>
  s.toLowerCase().normalize("NFC")
    .replace(/[а-яђјљњћџ]/g, (c) => ({ а: "a", б: "b", в: "v", г: "g", д: "d", ђ: "đ", е: "e", ж: "ž", з: "z", и: "i", ј: "j", к: "k", л: "l", љ: "lj", м: "m", н: "n", њ: "nj", о: "o", п: "p", р: "r", с: "s", т: "t", ћ: "ć", у: "u", ф: "f", х: "h", ц: "c", ч: "č", џ: "dž", ш: "š" } as Record<string, string>)[c] ?? c)
    .replace(/[^a-zčćšđž0-9 ]/g, " ").replace(/\s+/g, " ").trim()

async function main() {
  const cases = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-cases-2026-12-02.json"), "utf8"))
  const results = JSON.parse(fs.readFileSync(path.join(OUT, "prediction-audit-results-2026-12-02.json"), "utf8")).results
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const OBL: Record<string, string> = {}
  for (const r of (await c.query(`select jurisdiction, law_name_local from legal_articles where law_name_local ~* '(облигацион|obligacion|obvezn|^Obligacijski zakonik \\(OZ\\)$)' and law_name_local !~* 'neslužbeni' group by 1,2 having count(*) > 500`)).rows) OBL[r.jurisdiction] = r.law_name_local
  const scored: any[] = []
  for (const res of results) {
    const cs = cases.find((x: any) => x.id === res.id)
    const content: string = res.content ?? ""
    const sents = sentences(content.split("---META---")[0]!)
    const limitationSentences = sents.filter((s) => /zastar|застар|zastaran|rok|рок|godin|годин|let[aiu]?\b|letih|mesec|mjesec|месец|proteklo|prošlo|minil|preteklo/iu.test(s))
    const cites: any[] = []
    for (const s of sents) {
      const found = [...s.matchAll(CITE), ...s.matchAll(CITE_SLO)]
      for (const m of found) {
        const art = m[1]!
        const lawText = m[2]!.trim()
        const asserted = periods(s)
        const srcLaws: string[] = [...new Set((res.rag?.sources ?? []).map((x: any) => x.law as string))]
        const fl = fold(lawText)
        const law = srcLaws.find((l) => fold(l).includes(fl.slice(0, 18)) || fl.includes(fold(l).slice(0, 18))) ?? (/(obligac|obvezn|облигац)/i.test(lawText) ? OBL[cs.jurisdiction] : null)
        let stored: string | null = null
        if (law) {
          const r = await c.query(`select string_agg(text_local, ' ' order by paragraph_num nulls first) t from legal_articles where jurisdiction = $1 and law_name_local = $2 and article_num = $3`, [cs.jurisdiction, law, art])
          stored = r.rows[0]?.t ?? null
        }
        const inArticle = stored ? periods(stored) : []
        let verdict = "not_found"
        if (stored) {
          if (!asserted.length) verdict = "no_period_asserted"
          else if (!inArticle.length) verdict = "no_period"
          else verdict = asserted.some((a) => inArticle.some((b) => a.value === b.value && a.unit === b.unit)) ? "agree" : "disagree"
        }
        cites.push({ sentence: s.slice(0, 400), art, lawText: lawText.slice(0, 80), law, asserted: asserted.map((p) => `${p.value} ${p.unit}`), inArticle: [...new Set(inArticle.map((p) => `${p.value} ${p.unit}`))], verdict, articleHead: stored ? stored.replace(/\s+/g, " ").slice(0, 160) : null })
      }
    }
    scored.push({ id: res.id, jurisdiction: cs.jurisdiction, kind: cs.kind, truth: cs.truth, start: cs.start, filed: cs.filed, status: res.status, validation: res.rag?.validation ?? null, limitationSentences, citations: cites })
  }
  await c.end()
  const file = path.join(OUT, "prediction-audit-scored-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(scored, null, 1))
  for (const s of scored) {
    console.log(`\n######## ${s.id}  ${s.start} -> ${s.filed}  TRUTH ${s.truth.years}y ${s.truth.months}m ${s.truth.days}d  status ${s.status}  valid ${s.validation?.valid} invalid ${JSON.stringify(s.validation?.invalidCitations ?? [])}`)
    for (const l of s.limitationSentences) console.log("  · " + l.slice(0, 300))
    for (const ct of s.citations) console.log(`  [cite čl.${ct.art} | ${ct.lawText.slice(0, 40)}] asserted ${JSON.stringify(ct.asserted)} article ${JSON.stringify(ct.inArticle)} => ${ct.verdict}${ct.articleHead ? "\n      art: " + ct.articleHead.slice(0, 140) : ""}`)
  }
}
main().catch((e) => { console.error(e); process.exit(1) })
