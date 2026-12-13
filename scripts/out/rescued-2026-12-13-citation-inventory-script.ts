import fs from "fs"
import path from "path"
import dotenv from "dotenv"
const WT = "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app/.claude/worktrees/citation-form-inventory-872322"
dotenv.config({ path: "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app/.env.local", quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const HERE = "C:/Users/neco9/AppData/Local/Temp/claude/s/660486787709/scratchpad/cite"

type Ans = { src: string; jur: string; id: string; text: string }

async function loadDb(): Promise<Ans[]> {
  const mod: any = await import("file:///" + path.join(WT, "lib/supabase/admin.ts").replace(/\\/g, "/"))
  const sb: any = mod.supabaseAdmin ?? mod.default ?? Object.values(mod)[0]
  const out: Ans[] = []
  const cp = await sb.from("case_predictions").select("id, jurisdiction, full_analysis")
  if (cp.error) throw cp.error
  for (const r of cp.data ?? []) if (r.full_analysis) out.push({ src: "db:case_predictions.full_analysis", jur: String(r.jurisdiction), id: r.id, text: r.full_analysis })
  const da = await sb.from("document_analyses").select("*")
  if (da.error) throw da.error
  for (const r of da.data ?? []) out.push({ src: "db:document_analyses.full_report", jur: String((r as any).jurisdiction ?? "?"), id: (r as any).id, text: typeof (r as any).full_report === "string" ? (r as any).full_report : JSON.stringify((r as any).full_report ?? "") })
  return out
}

async function main() {
  const { extractArticleReferences } = await import("file:///" + path.join(WT, "lib/legalRag.ts").replace(/\\/g, "/"))
  const db = await loadDb()
  const local: Ans[] = JSON.parse(fs.readFileSync(path.join(HERE, "answers-local-all.json"), "utf8")).map((a: any) => ({ src: "local:" + a.file, jur: a.jur, id: a.id, text: a.text }))
  const all = [...db, ...local]
  fs.writeFileSync(path.join(HERE, "db-answers.json"), JSON.stringify(db))

  const JUR = ["serbia", "croatia", "slovenia", "montenegro", "bih_rs", "bih_fbih", "bih_brcko"]
  const count: Record<string, { db: number; local: number; dbWithCl: number; localWithCl: number }> = {}
  for (const j of [...JUR, "?"]) count[j] = { db: 0, local: 0, dbWithCl: 0, localWithCl: 0 }
  // the net: any word beginning with čl / чл (any case), with what precedes and follows
  const NET = /(?<![\p{L}\p{N}])([čČ][lL]|[чЧ][лЛ])\p{L}*\.?/gu
  // what an over-wide reading says is cited: numbers right after the word, and a list after them
  const NUM = String.raw`\d+(?:\.\d+)*(?:\s?[\p{L}](?![\p{L}]))?\.?`
  const AFTER = new RegExp(String.raw`^\s*(${NUM}(?:\s*(?:,|i|и|in|ili|или|ali|do|до|–|-|—|and|to)\s*${NUM})*)`, "u")
  const BEFORE = /(\d+(?:\.\d+)*[\p{L}]?\.)\s*$/u
  type Occ = { jur: string; src: string; word: string; form: string; numsBefore: string | null; numsAfter: string | null; ctx: string; span: string; reader: string[] }
  const occ: Occ[] = []
  const readerTotals: Record<string, number> = {}
  for (const a of all) {
    const j = JUR.includes(a.jur) ? a.jur : "?"
    const isDb = a.src.startsWith("db:")
    count[j][isDb ? "db" : "local"]++
    let hit = false
    readerTotals[j] = (readerTotals[j] ?? 0) + extractArticleReferences(a.text).length
    for (const m of a.text.matchAll(NET)) {
      hit = true
      const s = m.index!, e = s + m[0].length
      const pre = a.text.slice(Math.max(0, s - 14), s)
      const after = a.text.slice(e, e + 60)
      const am = AFTER.exec(after)
      const bm = BEFORE.exec(pre)
      const numsAfter = am ? am[1].trim() : null
      const numsBefore = bm ? bm[1] : null
      const spanStart = bm ? s - (pre.length - bm.index!) : s
      const spanEnd = am ? e + am[0].length : e
      const span = a.text.slice(spanStart, spanEnd)
      const shape = (x: string) => x.replace(/\d+/g, "N").replace(/\s+/g, " ")
      const form = `${numsBefore ? shape(numsBefore) + " " : ""}${m[0].toLowerCase()}${numsAfter ? " " + shape(numsAfter) : ""}`
      const ctx = a.text.slice(Math.max(0, s - 40), Math.min(a.text.length, spanEnd + 40)).replace(/\s+/g, " ")
      occ.push({ jur: j, src: a.src, word: m[0], form, numsBefore, numsAfter, ctx, span, reader: extractArticleReferences(span) })
    }
    if (hit) count[j][isDb ? "dbWithCl" : "localWithCl"]++
  }
  fs.writeFileSync(path.join(HERE, "occ.json"), JSON.stringify(occ))
  console.log(JSON.stringify({ count, readerTotals, occurrences: occ.length }, null, 1))
}
main().catch((e) => { console.error(e); process.exit(1) })
