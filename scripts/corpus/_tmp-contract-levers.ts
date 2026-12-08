/**
 * READ-ONLY, no model call (embeddings only). Three configurations against today's stored runs
 * (scripts/out/contract-retrieval-2026-12-07.json, wizard path):
 *
 *   lang    the real path, retrieveLegalContext(localName, j, { category, categoryMode: "hint", k: 7 }),
 *           with the contract type named as the stored act names it.
 *   filter  today's English query, candidate set = the governing act(s) and range(s) only.
 *   both    the local name, candidate set = the governing range.
 *
 * Filter simulation (matchLegalArticles in hint mode runs the vector channel only):
 *   query embeddings = one per getScriptVariants(query), as runMaxCosineVector does;
 *   similarity = max cosine over them, exact (the RPC uses IVFFlat, approximate);
 *   threshold = the jurisdiction's default, then its low retry if nothing clears it;
 *   yield = k*2 = 14, apparatus penalty (×0.75) where the runtime applies it, then
 *   deduplicateChunks (law_name + article_num). Area rerank is skipped: within one act every row
 *   has the same law_category, so the hint moves them together.
 *   No governing act, or nothing clears the low retry → fall back to the unfiltered path
 *   (filter: today's stored run; both: the lang run) and record that it fell back.
 *
 * Output: scripts/out/contract-levers-2026-12-08.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"
import OpenAI from "openai"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const IN = path.join(process.cwd(), "scripts", "out", "contract-retrieval-2026-12-07.json")
const OUT = path.join(process.cwd(), "scripts", "out", "contract-levers-2026-12-08.json")

type J = "serbia" | "croatia" | "bih_fbih" | "bih_rs" | "bih_brcko" | "montenegro" | "slovenia"
type T = "employment" | "service" | "sales" | "lease" | "nda" | "partnership"
const CATEGORY: Record<T, string> = { employment: "labor", sales: "civil", nda: "confidentiality", service: "civil", lease: "civil", partnership: "commercial" }

/**
 * The type as the stored act names it (nominative of the definition article / chapter heading,
 * in the act's script). Marked * where no stored act defines it and the name is the sister
 * act's term (these pairs have no governing act; they only test the fallback).
 */
const NAME: Record<J, Record<T, string>> = {
  serbia: { employment: "уговор о раду", service: "уговор о делу", sales: "уговор о продаји", lease: "уговор о закупу", nda: "пословна тајна", partnership: "уговор о ортаклуку" /* * */ },
  croatia: { employment: "ugovor o radu", service: "ugovor o djelu", sales: "ugovor o kupoprodaji", lease: "ugovor o najmu", nda: "poslovna tajna", partnership: "ugovor o ortaštvu" },
  bih_fbih: { employment: "ugovor o radu", service: "ugovor o djelu", sales: "ugovor o prodaji", lease: "ugovor o zakupu", nda: "poslovna tajna" /* * */, partnership: "ugovor o ortakluku" /* * */ },
  bih_rs: { employment: "уговор о раду", service: "ugovor o djelu", sales: "ugovor o prodaji", lease: "ugovor o zakupu", nda: "poslovna tajna" /* * */, partnership: "ugovor o ortakluku" /* * */ },
  bih_brcko: { employment: "ugovor o radu", service: "ugovor o djelu" /* * */, sales: "ugovor o prodaji" /* * */, lease: "ugovor o zakupu" /* * */, nda: "poslovna tajna" /* * */, partnership: "ugovor o ortakluku" /* * */ },
  montenegro: { employment: "ugovor o radu", service: "ugovor o djelu", sales: "ugovor o prodaji", lease: "ugovor o zakupu", nda: "poslovna tajna" /* * */, partnership: "ugovor o ortakluku" },
  slovenia: { employment: "pogodba o zaposlitvi", service: "podjemna pogodba", sales: "prodajna pogodba", lease: "zakupna (najemna) pogodba", nda: "poslovna skrivnost", partnership: "družbena pogodba" },
}

// The governing map used to score yesterday (Postgres regex on law_name_local, article range).
type R = { re: string; lo: number; hi: number }
const ZOO_SR = "^ЗАКОН о облигационим односима$"
const ZOO_HR = "^Zakon o obveznim odnosima$"
const ZOO_FB = '^(Zakon o obligacionim odnosima FBiH|ZAKON O OBLIGACIONIM ODNOSIMA\\("Sl\\. list SFRJ")'
const ZOO_RS = "^(Zakon o obligacionim odnosima RS|ZAKON O OBLIGACIONIM ODNOSIMA$)"
const ZOO_ME = "^ZAKON O OBLIGACIONIM ODNOSIMA$"
const OZ_SI = "^Obligacijski zakonik \\((OZ|uradno prečiščeno besedilo\\) \\(OZ-UPB1)\\)$"
const ALL = 100000
const GOV: Record<J, Partial<Record<T, R[]>>> = {
  serbia: {
    employment: [{ re: "^ЗАКОН о раду$", lo: 24, hi: 43 }],
    service: [{ re: ZOO_SR, lo: 600, hi: 629 }], sales: [{ re: ZOO_SR, lo: 454, hi: 550 }], lease: [{ re: ZOO_SR, lo: 567, hi: 599 }],
    nda: [{ re: "^ЗАКОН о заштити пословне тајне$", lo: 1, hi: ALL }, { re: ZOO_SR, lo: 1, hi: 452 }],
  },
  croatia: {
    employment: [{ re: "^Zakon o radu$", lo: 10, hi: 25 }],
    service: [{ re: ZOO_HR, lo: 590, hi: 619 }], sales: [{ re: ZOO_HR, lo: 376, hi: 473 }], lease: [{ re: ZOO_HR, lo: 550, hi: 578 }],
    nda: [{ re: ZOO_HR, lo: 1, hi: 375 }], partnership: [{ re: ZOO_HR, lo: 637, hi: 660 }],
  },
  bih_fbih: {
    employment: [{ re: '^ZAKON O RADU\\("Sl\\. novine FBiH"', lo: 20, hi: 34 }],
    service: [{ re: ZOO_FB, lo: 600, hi: 629 }], sales: [{ re: ZOO_FB, lo: 454, hi: 550 }], lease: [{ re: ZOO_FB, lo: 567, hi: 599 }],
    nda: [{ re: ZOO_FB, lo: 1, hi: 452 }],
  },
  bih_rs: {
    employment: [{ re: "^Закон о раду$", lo: 29, hi: 42 }],
    service: [{ re: ZOO_RS, lo: 600, hi: 629 }], sales: [{ re: ZOO_RS, lo: 454, hi: 550 }], lease: [{ re: ZOO_RS, lo: 567, hi: 599 }],
    nda: [{ re: ZOO_RS, lo: 1, hi: 452 }],
  },
  bih_brcko: { employment: [{ re: "^ZAKON O RADU BRČKO DISTRIKTA BOSNE I HERCEGOVINE$", lo: 17, hi: 33 }] },
  montenegro: {
    employment: [{ re: "^ZAKON O RADU$", lo: 20, hi: 39 }],
    service: [{ re: ZOO_ME, lo: 669, hi: 697 }], sales: [{ re: ZOO_ME, lo: 463, hi: 560 }], lease: [{ re: ZOO_ME, lo: 595, hi: 636 }],
    nda: [{ re: ZOO_ME, lo: 1, hi: 461 }], partnership: [{ re: ZOO_ME, lo: 716, hi: 738 }],
  },
  slovenia: {
    employment: [{ re: "^Zakon o delovnih razmerjih \\(ZDR-1\\)$", lo: 11, hi: 35 }],
    service: [{ re: OZ_SI, lo: 619, hi: 648 }], sales: [{ re: OZ_SI, lo: 435, hi: 527 }],
    lease: [{ re: OZ_SI, lo: 587, hi: 618 }, { re: "^Stanovanjski zakon \\(SZ-1\\)$", lo: 83, hi: ALL }],
    nda: [{ re: "^Zakon o poslovni skrivnosti \\(ZPosS\\)$", lo: 1, hi: ALL }, { re: OZ_SI, lo: 1, hi: 434 }],
    partnership: [{ re: OZ_SI, lo: 990, hi: 1002 }],
  },
}

const LOWER = new Set(["bih_fbih", "bih_rs", "bih_brcko", "croatia", "montenegro", "slovenia"])
const thresholds = (j: string) => (LOWER.has(j) ? { def: 0.2, low: 0.15 } : { def: 0.3, low: 0.22 })
const APPARATUS = new Set(["montenegro", "serbia", "bih_fbih", "bih_rs", "bih_brcko"])

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
const embCache = new Map<string, number[]>()
async function embed(text: string): Promise<number[]> {
  const hit = embCache.get(text)
  if (hit) return hit
  const r = await openai.embeddings.create({ model: "text-embedding-3-small", input: text })
  const e = r.data[0]!.embedding
  embCache.set(text, e)
  return e
}
function cos(a: number[], b: number[]) {
  let d = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { d += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]! }
  return d / Math.sqrt(na * nb)
}

async function main() {
  if (fs.existsSync(OUT)) throw new Error("refusing to overwrite " + OUT)
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { retrieveLegalContext } = require("../../lib/legalRag")
  const { getScriptVariants } = require("../../lib/serbianTransliteration")
  const { isApparatusProvision } = require("../../lib/provisionKind")
  /* eslint-enable @typescript-eslint/no-require-imports */
  const today = JSON.parse(fs.readFileSync(IN, "utf8")).filter((r: any) => r.path === "wizard")
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  await c.query("SET default_transaction_read_only = on")
  await c.query("SET statement_timeout = '600s'")

  const rangeRows = new Map<string, any[]>()
  async function candidates(j: J, t: T) {
    const key = `${j}/${t}`
    if (rangeRows.has(key)) return rangeRows.get(key)!
    const rs = GOV[j][t] ?? []
    const all: any[] = []
    for (const r of rs) {
      const q = await c.query(
        `select id, law_name, law_name_local, law_category, article_num, is_excerpt, text, text_local, embedding::text emb
           from legal_articles
          where jurisdiction = $1 and law_name_local ~ $2 and applies_before is null and embedding is not null
            and nullif(substring(article_num from '^[0-9]+'), '')::int between $3 and $4`,
        [j, r.re, r.lo, r.hi],
      )
      for (const row of q.rows) all.push({ ...row, emb: JSON.parse(row.emb) as number[] })
    }
    rangeRows.set(key, all)
    return all
  }

  const row = (x: any, i: number) => ({
    rank: i + 1, id: x.id, law: x.law_name_local, art: x.article_num, exc: x.is_excerpt ?? null, cat: x.law_category,
    sim: Math.round(x.similarity * 1000) / 1000,
    start: String(x.text_local || x.text || "").replace(/\s+/g, " ").slice(0, 160),
  })

  async function filtered(query: string, j: J, t: T): Promise<{ chunks: any[]; note: string } | null> {
    const cands = await candidates(j, t)
    if (cands.length === 0) return null
    const variants = [...new Set(getScriptVariants(query.trim().replace(/\s+/g, " ")) as string[])]
    const qe = await Promise.all(variants.map(embed))
    const scored = cands.map((x) => ({ ...x, similarity: Math.max(...qe.map((e) => cos(e, x.emb))) }))
    const th = thresholds(j)
    let used = th.def
    let pass = scored.filter((x) => x.similarity >= th.def)
    if (pass.length === 0) { used = th.low; pass = scored.filter((x) => x.similarity >= th.low) }
    if (pass.length === 0) return null
    pass.sort((a, b) => b.similarity - a.similarity)
    let y = pass.slice(0, 14)
    if (APPARATUS.has(j)) {
      y = y.map((x) => (isApparatusProvision(String(x.text_local || x.text || "")) ? { ...x, similarity: x.similarity * 0.75 } : x))
      y.sort((a, b) => b.similarity - a.similarity)
    }
    const dedup = new Map<string, any>()
    for (const x of y) {
      const k = `${x.law_name}-${x.article_num}`
      if (!dedup.has(k) || x.similarity > dedup.get(k).similarity) dedup.set(k, x)
    }
    const chunks = [...dedup.values()].sort((a, b) => b.similarity - a.similarity)
    return { chunks, note: `candidates ${cands.length}, passed ${pass.length} at ${used}, variants ${variants.length}` }
  }

  // Check the simulation against the live RPC: exact cosine of today's rank-1 rows vs the stored similarity.
  const out: any = { calibration: [], runs: [] }
  for (const r of today) {
    const top = r.chunks[0]
    if (!top) continue
    const e = await c.query("select embedding::text emb from legal_articles where id = $1", [top.id])
    const v = JSON.parse(e.rows[0].emb) as number[]
    const variants = [...new Set(getScriptVariants(r.query.trim().replace(/\s+/g, " ")) as string[])]
    const qe = await Promise.all(variants.map(embed))
    const exact = Math.max(...qe.map((q) => cos(q, v)))
    out.calibration.push({ j: r.jurisdiction, t: r.type, stored: top.sim, exact: Math.round(exact * 1000) / 1000 })
  }

  for (const r of today) {
    const j = r.jurisdiction as J
    const t = r.type as T
    const name = NAME[j][t]
    const lang = await retrieveLegalContext(name, j, { category: CATEGORY[t], categoryMode: "hint", k: 7 })
    const langChunks = lang.chunks.map(row)
    const f = await filtered(r.query, j, t)
    const b = await filtered(name, j, t)
    out.runs.push({
      jurisdiction: j, type: t, name,
      today: { chunks: r.chunks },
      lang: { chunks: langChunks },
      filter: f ? { chunks: f.chunks.map(row), note: f.note, fallback: false } : { chunks: r.chunks, note: "fallback: today", fallback: true },
      both: b ? { chunks: b.chunks.map(row), note: b.note, fallback: false } : { chunks: langChunks, note: "fallback: lang", fallback: true },
    })
    const top = (x: any[]) => x.slice(0, 2).map((y: any) => `${String(y.law).slice(0, 22)} ${y.art}`).join(" | ")
    console.error(j.padEnd(10), t.padEnd(11), "lang:", top(langChunks), "|| filter:", f ? top(f.chunks.map(row)) : "FALLBACK", "|| both:", b ? top(b.chunks.map(row)) : "FALLBACK")
  }
  await c.end()
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.error("wrote", OUT, "embeddings", embCache.size)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
