/**
 * READ-ONLY. For each disagreeing BiH pair, which copy does research page 1 show?
 *
 * Same pipeline and arguments as scripts/corpus/measure-research-pages.ts:
 * matchLegalArticles (matchCount 11, threshold 0.25, retry on, act-type
 * penalty on, keywordRpcLimit 100), best row per legalArticleMergeKey,
 * compareLegalChunks, splitByRelevanceTier, first 10 primary rows.
 * Nothing is written to the database (IDF persist disabled).
 * Query embeddings are cached in scripts/out/dup-law-winner-embcache-2026-12-02.json
 * (a new file; the research-pages cache is not touched).
 * Output: scripts/out/dup-law-winner-2026-12-02.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const OUT = path.join(process.cwd(), "scripts", "out")
const CACHE = path.join(OUT, "dup-law-winner-embcache-2026-12-02.json")
const cache: Record<string, number[]> = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, "utf8")) : {}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Embeddings } = require("openai/resources/embeddings")
const create = Embeddings.prototype.create
Embeddings.prototype.create = function (body: { input: unknown; model: string }, opts: unknown) {
  const input = body.input
  if (typeof input === "string" && cache[input]) {
    return Promise.resolve({ data: [{ embedding: cache[input], index: 0, object: "embedding" }], model: body.model, object: "list", usage: { prompt_tokens: 0, total_tokens: 0 } })
  }
  return create.call(this, body, opts).then((res: { data: Array<{ embedding: number[] }> }) => {
    if (typeof input === "string") cache[input] = res.data[0]!.embedding
    return res
  })
}
/* eslint-disable @typescript-eslint/no-require-imports */
const rag = require("../../lib/legalRag")
const { splitByRelevanceTier } = require("../../lib/ragThresholds")
/* eslint-enable @typescript-eslint/no-require-imports */

/** Pair id = jurisdiction|law key|article (law key from dup-law-corpus). Queries: what a lawyer would type. */
export const PROBES: Array<{ pair: [string, string, string]; queries: string[] }> = [
  {
    pair: ["bih_rs", "zakon o obligacionim odnosima", "371"],
    queries: ["opšti rok zastarjelosti", "opšti rok zastarelosti", "zastarjelost potraživanja", "zastarelost potraživanja", "rok zastare potraživanja", "koliko traje opšti rok zastarjelosti potraživanja"],
  },
  {
    pair: ["bih_fbih", "zakon o obligacionim odnosima", "371"],
    queries: ["opšti rok zastarjelosti", "zastarjelost potraživanja", "zastarelost potraživanja", "rok zastare potraživanja", "koliko traje opšti rok zastarjelosti potraživanja"],
  },
  {
    pair: ["bih_fbih", "zakon o obligacionim odnosima", "233"],
    queries: ["javno obećanje nagrade prestanak obaveze", "rok za javno obećanje nagrade", "obećanje nagrade"],
  },
  {
    pair: ["bih_rs", "zakon o obligacionim odnosima", "724"],
    queries: ["ugostiteljska ostava", "odgovornost ugostitelja za stvari gostiju", "ugostitelj kao ostavoprimac"],
  },
  {
    pair: ["bih_rs", "zakon o obligacionim odnosima", "438"],
    queries: ["obavještavanje dužnika o ustupanju potraživanja", "obaveštavanje dužnika o ustupanju", "ustupanje potraživanja cesija"],
  },
  {
    pair: ["bih_fbih", "zakon o pravobranilaštvu bosne i hercegovine", "13"],
    queries: ["mišljenje pravobranilaštva prije zaključenja ugovora", "nadležnost pravobranilaštva Bosne i Hercegovine", "pravobranilaštvo BiH ugovor o kupoprodaji imovine"],
  },
]

async function main() {
  const sub = JSON.parse(fs.readFileSync(path.join(OUT, "dup-law-substance-2026-12-02-v4.json"), "utf8"))
  const result: any[] = []
  for (const probe of PROBES) {
    const [jur, law, art] = probe.pair
    const p = sub.pairs.find((x: any) => x.jurisdiction === jur && x.law === law && x.article === art)
    if (!p) throw new Error("pair not found " + probe.pair.join("|"))
    const idsA = new Set<string>(p.idsA), idsB = new Set<string>(p.idsB)
    for (const query of probe.queries) {
      const res = await rag.matchLegalArticles({ query, jurisdiction: jur, category: null, matchCount: 11, keywordRpcLimit: 100, similarityThreshold: 0.25, retryIfEmpty: true, applyActTypePenalty: true })
      const best = new Map<string, any>()
      for (const c of res.chunks) { const k = rag.legalArticleMergeKey(c); const e = best.get(k); if (!e || c.similarity > e.similarity) best.set(k, c) }
      const final = [...best.values()].sort(rag.compareLegalChunks)
      const primary = splitByRelevanceTier(final).primary
      const find = (ids: Set<string>) => { const i = primary.findIndex((c: any) => ids.has(c.id)); return i < 0 ? null : { rank: i + 1, sim: Math.round(primary[i].similarity * 1000) / 1000, ch: primary[i].matchChannel ?? "vector" } }
      const a = find(idsA), b = find(idsB)
      const onPage = (x: any) => x != null && x.rank <= 10
      const shown = onPage(a) && onPage(b) ? (a!.rank < b!.rank ? "both, A first" : "both, B first") : onPage(a) ? "A only" : onPage(b) ? "B only" : "neither"
      result.push({ pair: probe.pair.join("|"), query, A: a, B: b, shown, page1: primary.slice(0, 10).map((c: any) => `${c.law_name_local.slice(0, 50)} čl.${c.article_num} ${Math.round(c.similarity * 1000) / 1000}`), incomplete: Boolean(res.timing.keywordTimedOut || res.timing.vectorFailed || res.timing.keywordPhraseCircuitBreaker) })
      console.error(probe.pair.join("|").padEnd(55), query.padEnd(50), shown.padEnd(14), "A", a ? `#${a.rank} ${a.sim}` : "-", "B", b ? `#${b.rank} ${b.sim}` : "-")
    }
  }
  fs.writeFileSync(CACHE, JSON.stringify(cache))
  const file = path.join(OUT, "dup-law-winner-2026-12-02.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(result, null, 1))
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
