/**
 * READ-ONLY. The excerpt the research page shows for each copy, per probe query.
 * excerptAround / excerptAroundQuery / buildExcerpt are copied from
 * app/api/research/search/route.ts (not exported there); keep in step if it changes.
 * Output: scripts/out/dup-law-excerpts-2026-12-02.json (refuses to overwrite).
 */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
import { parseSearchTokens } from "../../lib/highlightSearchTerms"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")
function excerptAround(h: string, needle: string, radius = 140): string | null {
  const n = needle?.trim(); if (!h || !n) return null
  const idx = h.toLowerCase().indexOf(n.toLowerCase()); if (idx === -1) return null
  const start = Math.max(0, idx - radius), end = Math.min(h.length, idx + n.length + radius)
  return `${start > 0 ? "…" : ""}${h.slice(start, end).trim()}${end < h.length ? "…" : ""}`
}
function excerptAroundQuery(h: string, q: string, radius = 160): string | null {
  for (const needle of [q, ...parseSearchTokens(q, 3, 10)]) { const ex = excerptAround(h, needle, radius); if (ex) return ex }
  return null
}
function buildExcerpt(s: string, q: string): string {
  const t = s.trim(); if (!t) return ""
  return excerptAroundQuery(t, q) ?? (t.length <= 260 ? t : `${t.slice(0, 260).trim()}…`)
}
async function main() {
  const winner = JSON.parse(fs.readFileSync(path.join(OUT, "dup-law-winner-2026-12-02.json"), "utf8"))
  const sub = JSON.parse(fs.readFileSync(path.join(OUT, "dup-law-substance-2026-12-02-v4.json"), "utf8"))
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const out: any[] = []
  for (const w of winner) {
    const [jur, law, art] = w.pair.split("|")
    const p = sub.pairs.find((x: any) => x.jurisdiction === jur && x.law === law && x.article === art)
    const rows = (await c.query(`select id, coalesce(text_local, text) t from legal_articles where id = any($1)`, [[...p.idsA, ...p.idsB]])).rows
    const text = (ids: string[]) => rows.filter((r: any) => ids.includes(r.id)).map((r: any) => r.t).join(" ")
    out.push({ pair: w.pair, query: w.query, shown: w.shown, excerptA: buildExcerpt(text(p.idsA), w.query), excerptB: buildExcerpt(text(p.idsB), w.query) })
  }
  await c.end()
  const file = path.join(OUT, "dup-law-excerpts-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("exists")
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  for (const o of out.filter((o) => /371|724|233|\|13$/.test(o.pair))) console.log(`\n${o.pair} | ${o.query} | ${o.shown}\n  A: ${o.excerptA}\n  B: ${o.excerptB}`)
}
main()
