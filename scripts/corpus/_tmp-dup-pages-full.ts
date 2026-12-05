/**
 * READ-ONLY companion to scripts/corpus/measure-research-pages.ts. Same
 * pipeline, same args, same pinned embeddings; keeps the whole primary tier
 * (not just 10) so we can see what a duplicate pushed off page 1.
 * Writes scripts/out/dup-law-pages-full-2026-12-01.json. Does not write the cache.
 */
import path from "path"; import fs from "fs"; import dotenv from "dotenv"
const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const OUT = path.join(process.cwd(), "scripts", "out")
const cache: Record<string, number[]> = JSON.parse(fs.readFileSync(path.join(OUT, "research-pages-embcache.json"), "utf8"))
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Embeddings } = require("openai/resources/embeddings")
let misses = 0
Embeddings.prototype.create = function (body: { input: unknown; model: string }) {
  const input = body.input
  if (typeof input === "string" && cache[input]) return Promise.resolve({ data: [{ embedding: cache[input], index: 0, object: "embedding" }], model: body.model, object: "list", usage: { prompt_tokens: 0, total_tokens: 0 } })
  misses++
  throw new Error("cache miss (refusing a fresh embedding): " + String(input))
}
/* eslint-disable @typescript-eslint/no-require-imports */
// Query set read from the committed script's source (requiring it would run it).
const SRC = fs.readFileSync(path.join(__dirname, "measure-research-pages.ts"), "utf8")
const grab = (name: string) =>
  JSON.parse(
    "[" +
      SRC.split(`export const ${name}`)[1]!
        .split("= [")[1]!
        .split("\n]")[0]!
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/,\s*$/, "")
        .trim() +
      "]",
  )
const RESEARCH_PAGE_SET = grab("RESEARCH_PAGE_SET")
const RESEARCH_PAGE_EXTRA = grab("RESEARCH_PAGE_EXTRA")
const rag = require("../../lib/legalRag")
const { splitByRelevanceTier } = require("../../lib/ragThresholds")
async function main() {
  const out: Record<string, unknown> = {}
  const all = [...RESEARCH_PAGE_SET.map((q: string[]) => [...q, true]), ...RESEARCH_PAGE_EXTRA.map((q: string[]) => [...q, false])]
  for (const [query, jurisdiction, inSet] of all) {
    const res = await rag.matchLegalArticles({ query, jurisdiction, category: null, matchCount: 11, keywordRpcLimit: 100, similarityThreshold: 0.25, retryIfEmpty: true, applyActTypePenalty: true })
    const best = new Map<string, any>()
    for (const chunk of res.chunks) { const key = rag.legalArticleMergeKey(chunk); const e = best.get(key); if (!e || chunk.similarity > e.similarity) best.set(key, chunk) }
    const final = [...best.values()].sort(rag.compareLegalChunks)
    const tiers = splitByRelevanceTier(final)
    const map = (c: any, i: number) => ({ pos: i + 1, id: c.id, law: c.law_name_local, art: c.article_num, para: c.paragraph_num, amend: c.amending_act ?? null, exc: c.is_excerpt ?? null, sim: Math.round(c.similarity * 1000) / 1000, ch: c.matchChannel ?? "vector", capKey: rag.legalArticleCapKey(c) })
    out[`${query}|${jurisdiction}`] = { set: inSet, rawChunks: res.chunks.length, primary: tiers.primary.map(map), lowConfidence: tiers.lowConfidence.map(map), incomplete: Boolean(res.timing.keywordTimedOut || res.timing.vectorFailed || res.timing.keywordPhraseCircuitBreaker) }
    console.error(`${query}|${jurisdiction}`.slice(0, 56).padEnd(56), "chunks", res.chunks.length, "primary", tiers.primary.length)
  }
  const file = path.join(OUT, "dup-law-pages-full-2026-12-01.json")
  if (fs.existsSync(file)) throw new Error("exists")
  fs.writeFileSync(file, JSON.stringify(out, null, 1))
  console.error("misses", misses)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
