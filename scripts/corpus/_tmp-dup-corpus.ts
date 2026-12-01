/**
 * READ-ONLY. Corpus-wide size of the same-law-under-two-names defect.
 * Session is SET default_transaction_read_only = on. Writes only
 * scripts/out/dup-law-corpus-2026-12-01.json in this worktree.
 *
 * Tiers (a name pair joins at the first tier that equates them):
 *  T1  lib/lawNameDisplay.normaliseLawName outputs are identical.
 *  T2  identical after lib/legalActParentParse.normaliseLawName (case,
 *      script, punctuation fold) of the T1 output. Both are existing code.
 *  T3  NOT the normaliser. Extra measurement rules:
 *      - drop a trailing tag naming the row's own entity
 *        (bih_fbih: FBiH / Federacije BiH / Federacije Bosne i Hercegovine;
 *         bih_rs: RS / Republike Srpske; bih_brcko: Brčko distrikta BiH)
 *      - slovenia: key on the act code with -UPBn removed, and drop
 *        "(uradno prečiščeno besedilo)". KZ-1-UPB2 = KZ-1; KZ-UPB1 = KZ;
 *        KZ != KZ-1. Lettered amendments (ZJU-B) are their own acts.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"
import { normaliseLawName as displayName } from "../../lib/lawNameDisplay"
import { normaliseLawName as foldName } from "../../lib/legalActParentParse"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })

const ENTITY_TAG: Record<string, RegExp> = {
  bih_fbih:
    /\s*(?:FBiH|F\s*BiH|Federacije\s+BiH|Federacije\s+Bosne\s+i\s+Hercegovine|Federacije\s+Bosne\s+i\s+Hercegovina)\s*$/iu,
  bih_rs: /\s*(?:RS|Republike\s+Srpske|Републике\s+Српске)\s*$/iu,
  bih_brcko: /\s*(?:Brčko\s+distrikta(?:\s+(?:BiH|Bosne\s+i\s+Hercegovine))?|Брчко\s+дистрикта(?:\s+БиХ)?)\s*$/iu,
}

export function t1(name: string): string {
  return displayName(name)
}
export function t2(name: string): string {
  return foldName(t1(name))
}
export function t3(jurisdiction: string, name: string): string {
  let n = t1(name)
  if (jurisdiction === "slovenia") {
    const code = n.match(/\(([^()]*?)\)\s*$/u)?.[1]
    n = n.replace(/\s*\(uradno prečiščeno besedilo\)/giu, "")
    if (code && /^[A-ZČŠŽ][\wČŠŽčšž-]*$/u.test(code)) {
      const base = code.replace(/-UPB\d+$/u, "")
      const title = n.replace(/\s*\([^()]*\)\s*$/u, "")
      return `${foldName(title)}|${base.toLowerCase()}`
    }
    return foldName(n)
  }
  const tag = ENTITY_TAG[jurisdiction]
  if (tag) n = n.replace(/\s*[–—-]\s*$/u, "").replace(tag, "")
  return foldName(n)
}

type NameRow = { jurisdiction: string; law_name_local: string; n: number }

async function main() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await client.connect()
  await client.query("SET default_transaction_read_only = on")
  await client.query("SET statement_timeout = '600s'")

  const names = (
    await client.query<NameRow>(
      `select jurisdiction, law_name_local, count(*)::int n
         from legal_articles group by 1,2`,
    )
  ).rows

  // Group names per tier.
  const tierOf = new Map<string, "T1" | "T2" | "T3">()
  const groupKey = new Map<string, string>() // jur\0raw -> group id (T3 key)
  const groups = new Map<string, { jurisdiction: string; names: Map<string, { n: number; tier: string }> }>()
  for (const r of names) {
    const g = `${r.jurisdiction}\0${t3(r.jurisdiction, r.law_name_local)}`
    groupKey.set(`${r.jurisdiction}\0${r.law_name_local}`, g)
    if (!groups.has(g)) groups.set(g, { jurisdiction: r.jurisdiction, names: new Map() })
    groups.get(g)!.names.set(r.law_name_local, { n: r.n, tier: "" })
  }
  const multi = [...groups.entries()].filter(([, v]) => v.names.size > 1)
  // Tier of a group = loosest tier needed to join its members to one another
  // (per member: the tightest key it shares with another member).
  const nameTier = new Map<string, string>()
  for (const [, v] of multi) {
    const list = [...v.names.keys()]
    for (const a of list) {
      let best = "T3"
      for (const b of list) {
        if (a === b) continue
        if (t1(a) === t1(b)) best = "T1"
        else if (best !== "T1" && t2(a) === t2(b)) best = "T2"
      }
      nameTier.set(`${v.jurisdiction}\0${a}`, best)
      v.names.get(a)!.tier = best
    }
  }
  void tierOf

  // Pull rows for all names in multi-name groups.
  const wanted = multi.flatMap(([, v]) => [...v.names.keys()].map((n) => [v.jurisdiction, n]))
  const rows: Array<{
    id: string; jurisdiction: string; law_name_local: string; law_name: string; article_num: string
    paragraph_num: string | null; amending_act: string | null; is_excerpt: boolean | null
    len: number; h: string; source_url: string | null; law_category: string
    effective_date: string | null; created: string | null
  }> = []
  const BATCH = 200
  for (let i = 0; i < wanted.length; i += BATCH) {
    const part = wanted.slice(i, i + BATCH)
    const res = await client.query(
      `select id, jurisdiction, law_name_local, law_name, article_num, paragraph_num, amending_act,
              is_excerpt, length(coalesce(text_local, text)) len,
              md5(btrim(regexp_replace(coalesce(text_local, text), '[[:space:]]+', ' ', 'g'))) h,
              source_url, law_category, effective_date::text, created_at::date::text created
         from legal_articles
        where (jurisdiction, law_name_local) in (select * from unnest($1::text[], $2::text[]))`,
      [part.map((p) => p[0]), part.map((p) => p[1])],
    )
    rows.push(...res.rows)
    process.stderr.write(`rows ${rows.length}\r`)
  }
  await client.end()

  // (jurisdiction, group, article) with >= 2 distinct names.
  type Cell = { names: Set<string>; rows: typeof rows }
  const cells = new Map<string, Cell>()
  for (const r of rows) {
    const g = groupKey.get(`${r.jurisdiction}\0${r.law_name_local}`)!
    const k = `${g}\0${r.article_num}`
    if (!cells.has(k)) cells.set(k, { names: new Set(), rows: [] })
    const c = cells.get(k)!
    c.names.add(r.law_name_local)
    c.rows.push(r)
  }
  const byJur: Record<string, Record<string, number>> = {}
  const add = (j: string, f: string, v = 1) => {
    byJur[j] ??= {}
    byJur[j][f] = (byJur[j][f] ?? 0) + v
  }
  for (const [k, c] of cells) {
    const j = k.split("\0")[0]!
    add(j, "articles_in_multiname_laws")
    if (c.names.size < 2) continue
    const tiers = [...c.names].map((n) => nameTier.get(`${j}\0${n}`) ?? "T3")
    const tier = tiers.includes("T3") ? "T3" : tiers.includes("T2") ? "T2" : "T1"
    add(j, `dup_pairs_${tier}`)
    add(j, "dup_pairs")
    add(j, "dup_rows", c.rows.length)
    // Text agreement: does some article-level text hash appear under 2 names?
    const hashNames = new Map<string, Set<string>>()
    for (const r of c.rows) {
      if (!hashNames.has(r.h)) hashNames.set(r.h, new Set())
      hashNames.get(r.h)!.add(r.law_name_local)
    }
    const sameText = [...hashNames.values()].some((s) => s.size > 1)
    add(j, sameText ? `same_text_${tier}` : `diff_text_${tier}`)
    if (c.rows.every((r) => r.paragraph_num == null || r.paragraph_num === "")) add(j, "dup_pairs_all_whole_rows")
  }

  const groupList = multi.map(([g, v]) => ({
    jurisdiction: v.jurisdiction,
    key: g.split("\0")[1],
    names: [...v.names.entries()].map(([name, x]) => ({ name, rows: x.n, tier: x.tier })),
  }))
  const tierNameCounts: Record<string, Record<string, number>> = {}
  for (const g of groupList)
    for (const n of g.names) {
      tierNameCounts[g.jurisdiction] ??= {}
      tierNameCounts[g.jurisdiction][n.tier] = (tierNameCounts[g.jurisdiction][n.tier] ?? 0) + 1
    }

  const out = {
    generated: new Date().toISOString(),
    total_names: names.length,
    multi_name_groups: multi.length,
    by_jurisdiction: byJur,
    names_in_multi_groups_by_tier: tierNameCounts,
    groups: groupList.sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction) || a.key.localeCompare(b.key)),
  }
  const file = path.join(process.cwd(), "scripts", "out", "dup-law-corpus-2026-12-01.json")
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  fs.writeFileSync(file.replace(".json", "-rows.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n"))
  console.log(JSON.stringify({ total_names: out.total_names, multi_name_groups: out.multi_name_groups, by_jurisdiction: byJur, names_in_multi_groups_by_tier: tierNameCounts }, null, 1))
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1) })
