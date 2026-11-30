/**
 * Read-only measurement of research page 1 for the 26-query set.
 *
 * For each (query, jurisdiction) below it runs matchLegalArticles with the
 * production statute arguments (matchCount 11, threshold 0.25, retry on,
 * act-type penalty on, keywordRpcLimit 100). It then builds page 1 as
 * app/api/research/search/route.ts does for one jurisdiction:
 * mergeLegalChunks (best row per legalArticleMergeKey), compareLegalChunks,
 * splitByRelevanceTier, then the first 10 primary rows. It writes each page's
 * law, article, score and channel to scripts/out/research-pages-<tag>.json.
 * Query embeddings are pinned in scripts/out/research-pages-embcache.json, so
 * two runs compare like for like; a fresh embedding moves near-ties at rank 10.
 * `--pair ije:eka` pushes one dialect pair onto DIALECT_PAIRS in memory before
 * keywordVariants loads, to measure a pair without editing lib/dialectPairs.ts.
 * Nothing is written to the database: IDF persist is disabled, no usage or
 * search logs are written. Credentials come from .env.local and
 * scripts/outreach/.env (DATABASE_URL, NEXT_PUBLIC_SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY), read from ENV_DIR or the cwd.
 *
 * Rerun from the repo root (in a worktree, set ENV_DIR to the main checkout):
 *   npx tsx scripts/corpus/measure-research-pages.ts before
 *   npx tsx scripts/corpus/measure-research-pages.ts after --pair zastarjelost:zastarelost
 *   npx tsx scripts/corpus/measure-research-pages.ts compare before after
 * Run `before` first; it fills the embedding cache that `after` then reuses.
 * Read every page that changes for substance, not scores alone.
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"

const OUT = path.join(process.cwd(), "scripts", "out")
const CACHE = path.join(OUT, "research-pages-embcache.json")

/**
 * The 26-query set, all seven jurisdictions. The first 11 are the specs in
 * scripts/verify-research-budget.ts. Page 1 of all 26 was identical between
 * this simulation and live runs on 2026-11-30.
 */
export const RESEARCH_PAGE_SET: Array<[query: string, jurisdiction: string]> = [
  ["смеша супстанци за производњу опојних дрога", "serbia"],
  ["diskriminacija na radnom mjestu", "serbia"],
  ["otkaz ugovora o radu", "serbia"],
  ["otkaz ugovora o radu", "bih_fbih"],
  ["rešenje o izvršenju", "serbia"],
  ["rješenje o izvršenju", "bih_fbih"],
  ["svjedok na sudu", "serbia"],
  ["uvjetna osuda", "bih_fbih"],
  ["nasljeđivanje po zakonu", "bih_fbih"],
  ["zastaranje odškodninske terjatve za povrnitev škode", "slovenia"],
  ["zastarelost potraživanja", "serbia"],
  ["ugovor o radu na određeno vrijeme", "croatia"],
  ["naknada štete", "croatia"],
  ["zastara potraživanja", "croatia"],
  ["otkaz ugovora o radu", "montenegro"],
  ["privremena mjera", "montenegro"],
  ["porez na dodatu vrijednost", "montenegro"],
  ["ugovor o zakupu", "bih_rs"],
  ["ostavinski postupak", "bih_rs"],
  ["mjera pritvora", "bih_brcko"],
  ["ugovor o djelu", "bih_brcko"],
  ["odpoved pogodbe o zaposlitvi", "slovenia"],
  ["denarna kazen", "slovenia"],
  ["naknada štete", "serbia"],
  ["ugovor o zakupu", "serbia"],
  ["zemljišne knjige", "bih_fbih"],
]

/**
 * Outside the set, measured alongside it. The zastarjelost/zastarelost pair
 * (held 2026-11-30) changed all three bih_rs / serbia pages below; the
 * ekavian bih_rs page lost five official ZOO articles to duplicates.
 */
export const RESEARCH_PAGE_EXTRA: Array<[query: string, jurisdiction: string]> = [
  ["zastarjelost potraživanja", "serbia"],
  ["zastarjelost potraživanja", "bih_rs"],
  ["zastarjelost potraživanja", "bih_brcko"],
  ["zastarjelost potraživanja", "montenegro"],
  ["zastarelost potraživanja", "bih_rs"],
]

type PageRow = { id: string; law: string; art: string; sim: number; ch: string }
type Pages = Record<string, { set: boolean; page1: string[]; rows: PageRow[]; incomplete: boolean }>

function compare(tagA: string, tagB: string): void {
  const read = (tag: string): Pages =>
    JSON.parse(fs.readFileSync(path.join(OUT, `research-pages-${tag}.json`), "utf8"))
  const a = read(tagA)
  const b = read(tagB)
  let changedInSet = 0
  for (const key of Object.keys(a)) {
    if (!b[key]) continue
    const same = JSON.stringify(a[key].page1) === JSON.stringify(b[key].page1)
    const sameSet =
      JSON.stringify([...a[key].page1].sort()) === JSON.stringify([...b[key].page1].sort())
    if (!same && a[key].set) changedInSet += 1
    console.log((same ? "SAME" : sameSet ? "ORDER" : "CHANGED").padEnd(8), a[key].set ? "set  " : "extra", key)
    if (same) continue
    const left = a[key].page1.filter((id) => !b[key].page1.includes(id))
    const entered = b[key].page1.filter((id) => !a[key].page1.includes(id))
    for (const row of a[key].rows.filter((r) => left.includes(r.id))) {
      console.log(`    - ${row.law.slice(0, 70)} čl. ${row.art} (${row.sim}, ${row.ch})`)
    }
    for (const row of b[key].rows.filter((r) => entered.includes(r.id))) {
      console.log(`    + ${row.law.slice(0, 70)} čl. ${row.art} (${row.sim}, ${row.ch})`)
    }
  }
  console.log(`\nset pages changed: ${changedInSet} / ${RESEARCH_PAGE_SET.length}`)
}

async function measure(tag: string, pair: string | null): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true })
  const cache: Record<string, number[]> = fs.existsSync(CACHE)
    ? JSON.parse(fs.readFileSync(CACHE, "utf8"))
    : {}
  let misses = 0
  // Pin query embeddings: every embeddings.create goes through the cache.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Embeddings } = require("openai/resources/embeddings")
  const create = Embeddings.prototype.create
  Embeddings.prototype.create = function (body: { input: unknown; model: string }, opts: unknown) {
    const input = body.input
    if (typeof input === "string" && cache[input]) {
      return Promise.resolve({
        data: [{ embedding: cache[input], index: 0, object: "embedding" }],
        model: body.model,
        object: "list",
        usage: { prompt_tokens: 0, total_tokens: 0 },
      })
    }
    misses += 1
    return create.call(this, body, opts).then((res: { data: Array<{ embedding: number[] }> }) => {
      if (typeof input === "string") cache[input] = res.data[0]!.embedding
      return res
    })
  }

  // Modules load after the env and the cache hook: legalRag builds its
  // OpenAI client at import time.
  /* eslint-disable @typescript-eslint/no-require-imports */
  if (pair) {
    const [ije, eka] = pair.split(":")
    if (!ije || !eka) throw new Error("--pair takes ije:eka")
    const { DIALECT_PAIRS } = require("../../lib/dialectPairs")
    DIALECT_PAIRS.push({ ije, eka })
  }
  const rag = require("../../lib/legalRag")
  const { splitByRelevanceTier } = require("../../lib/ragThresholds")
  /* eslint-enable @typescript-eslint/no-require-imports */

  const out: Pages = {}
  const all = [
    ...RESEARCH_PAGE_SET.map((q) => [...q, true] as const),
    ...RESEARCH_PAGE_EXTRA.map((q) => [...q, false] as const),
  ]
  for (const [query, jurisdiction, inSet] of all) {
    const res = await rag.matchLegalArticles({
      query,
      jurisdiction,
      category: null,
      matchCount: 11,
      keywordRpcLimit: 100,
      similarityThreshold: 0.25,
      retryIfEmpty: true,
      applyActTypePenalty: true,
    })
    const best = new Map<string, { id: string; similarity: number }>()
    for (const chunk of res.chunks) {
      const key = rag.legalArticleMergeKey(chunk)
      const existing = best.get(key)
      if (!existing || chunk.similarity > existing.similarity) best.set(key, chunk)
    }
    const final = [...best.values()].sort(rag.compareLegalChunks)
    const page1 = splitByRelevanceTier(final).primary.slice(0, 10)
    const key = `${query}|${jurisdiction}`
    out[key] = {
      set: inSet,
      page1: page1.map((c: { id: string }) => c.id),
      rows: page1.map((c: { id: string; law_name_local: string; article_num: string; similarity: number; matchChannel?: string }) => ({
        id: c.id,
        law: c.law_name_local,
        art: c.article_num,
        sim: Math.round(c.similarity * 1000) / 1000,
        ch: c.matchChannel ?? "vector",
      })),
      incomplete: Boolean(
        res.timing.keywordTimedOut || res.timing.vectorFailed || res.timing.keywordPhraseCircuitBreaker,
      ),
    }
    console.error(tag, key.slice(0, 56).padEnd(56), page1.length, out[key].incomplete ? "INCOMPLETE" : "")
  }
  fs.writeFileSync(path.join(OUT, `research-pages-${tag}.json`), JSON.stringify(out, null, 1))
  fs.writeFileSync(CACHE, JSON.stringify(cache))
  console.error(tag, "embedding cache misses:", misses)
}

const [mode, ...rest] = process.argv.slice(2)
if (!mode) throw new Error("usage: <tag> [--pair ije:eka] | compare <tagA> <tagB>")
if (mode === "compare") {
  if (rest.length !== 2) throw new Error("compare <tagA> <tagB>")
  compare(rest[0]!, rest[1]!)
} else {
  const at = rest.indexOf("--pair")
  measure(mode, at >= 0 ? rest[at + 1] ?? null : null).then(
    () => process.exit(0),
    (error) => {
      console.error(error)
      process.exit(1)
    },
  )
}
