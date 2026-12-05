/** READ-ONLY. Text comparison between duplicate copies. Writes scripts/out/dup-law-text-2026-12-01.json. */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"; import pg from "pg"
import { normaliseLawName as foldName } from "../../lib/legalActParentParse"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
const OUT = path.join(process.cwd(), "scripts", "out")
const corpus = JSON.parse(fs.readFileSync(path.join(OUT, "dup-law-corpus-2026-12-01.json"), "utf8"))
const SLO = ["javnih uslužbencih|zju", "obligacijski zakonik|oz", "kazenski zakonik|kz-1", "zakon o delovnih razmerjih|zdr-1", "pomorski zakonik|pz"]
const groups = corpus.groups.filter((g: any) => g.jurisdiction === "bih_fbih" || g.jurisdiction === "bih_rs" || (g.jurisdiction === "slovenia" && SLO.some((s) => g.key.endsWith(s))))
const fold = (t: string) => foldName(t).replace(/\s+/g, " ").trim()
const toks = (t: string) => new Set(fold(t).split(" ").filter(Boolean))
function jacc(a: Set<string>, b: Set<string>) { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1) }
async function main() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await c.connect(); await c.query("SET default_transaction_read_only = on")
  const report: any[] = []
  for (const g of groups) {
    const names = g.names.map((n: any) => n.name)
    const res = await c.query(`select law_name_local, article_num, paragraph_num, is_excerpt, coalesce(text_local,text) t from legal_articles where jurisdiction=$1 and law_name_local = any($2) order by article_num, paragraph_num nulls first`, [g.jurisdiction, names])
    const byName = new Map<string, Map<string, string>>()
    for (const r of res.rows) { const m = byName.get(r.law_name_local) ?? byName.set(r.law_name_local, new Map()).get(r.law_name_local)!; m.set(r.article_num, (m.get(r.article_num) ? m.get(r.article_num) + " " : "") + r.t) }
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const A = byName.get(names[i])!, B = byName.get(names[j])!
      const shared = [...A.keys()].filter((k) => B.has(k))
      let exactFold = 0, j95 = 0, j80 = 0, aLonger = 0, bLonger = 0, sumJ = 0
      const worst: any[] = []
      for (const k of shared) {
        const a = A.get(k)!, b = B.get(k)!
        if (fold(a) === fold(b)) exactFold++
        const jj = jacc(toks(a), toks(b)); sumJ += jj
        if (jj >= 0.95) j95++; if (jj >= 0.8) j80++
        if (a.length > b.length * 1.1) aLonger++; else if (b.length > a.length * 1.1) bLonger++
        worst.push({ art: k, j: Math.round(jj * 100) / 100, la: a.length, lb: b.length })
      }
      worst.sort((x, y) => x.j - y.j)
      report.push({ jurisdiction: g.jurisdiction, a: names[i], b: names[j], a_articles: A.size, b_articles: B.size, shared: shared.length, only_a: A.size - shared.length, only_b: B.size - shared.length, folded_equal: exactFold, jacc95: j95, jacc80: j80, mean_jacc: Math.round((sumJ / (shared.length || 1)) * 1000) / 1000, a_longer10pct: aLonger, b_longer10pct: bLonger, worst5: worst.slice(0, 5) })
    }
  }
  await c.end()
  const file = path.join(OUT, "dup-law-text-2026-12-01.json")
  if (fs.existsSync(file)) throw new Error("exists")
  fs.writeFileSync(file, JSON.stringify(report, null, 1))
  for (const r of report) console.log(r.jurisdiction.padEnd(9), `art ${r.a_articles}/${r.b_articles} shared ${r.shared} foldEq ${r.folded_equal} j95 ${r.jacc95} j80 ${r.jacc80} mean ${r.mean_jacc} longer a/b ${r.a_longer10pct}/${r.b_longer10pct}`, "\n   A", r.a.slice(0, 110), "\n   B", r.b.slice(0, 110))
}
main().catch((e) => { console.error(e.message); process.exit(1) })
