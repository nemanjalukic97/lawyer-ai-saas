/**
 * READ-ONLY. What statute text reaches the model in the four assistant features.
 *
 * For each query of the research page set it runs the retrieval each feature
 * uses in app/api/ai/route.ts and builds the statute part of the prompt with
 * the same functions:
 *   document_generation  retrieveLegalContext k=6 hint   -> formatLegalChunksBody (buildCombinedRagPrompt)
 *   contract_generation  retrieveLegalContext k=7 hint   -> ragResult.contextBlock (buildContractRagSystemPrompt)
 *   document_analysis    retrieveLegalContext k=8 hint   -> formatLegalChunksBody (buildCombinedRagPrompt)
 *   case_prediction      retrievePredictionLegalContext k=8 -> formatLegalChunksBody (buildCombinedRagPrompt)
 * Per chunk it checks that legislationChunkText (the stored article) appears
 * verbatim in the block, and that it equals the row in the database.
 * Query embeddings reuse scripts/out/research-pages-embcache.json read-only;
 * misses go to scripts/out/prompt-statute-embcache-2026-12-03.json.
 * Output: scripts/out/prompt-statute-text-2026-12-03.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"
import pg from "pg"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const OUT = path.join(process.cwd(), "scripts", "out")
const base: Record<string, number[]> = JSON.parse(fs.readFileSync(path.join(OUT, "research-pages-embcache.json"), "utf8"))
const MISS = path.join(OUT, "prompt-statute-embcache-2026-12-03.json")
const extra: Record<string, number[]> = fs.existsSync(MISS) ? JSON.parse(fs.readFileSync(MISS, "utf8")) : {}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Embeddings } = require("openai/resources/embeddings")
const create = Embeddings.prototype.create
Embeddings.prototype.create = function (body: { input: unknown; model: string }, opts: unknown) {
  const input = body.input
  const hit = typeof input === "string" ? base[input] ?? extra[input] : undefined
  if (hit) return Promise.resolve({ data: [{ embedding: hit, index: 0, object: "embedding" }], model: body.model, object: "list", usage: { prompt_tokens: 0, total_tokens: 0 } })
  return create.call(this, body, opts).then((res: { data: Array<{ embedding: number[] }> }) => {
    if (typeof input === "string") extra[input] = res.data[0]!.embedding
    return res
  })
}
/* eslint-disable @typescript-eslint/no-require-imports */
const rag = require("../../lib/legalRag")
const { retrievePredictionLegalContext } = require("../../lib/predictionRag")
/* eslint-enable @typescript-eslint/no-require-imports */

const SRC = fs.readFileSync(path.join(__dirname, "measure-research-pages.ts"), "utf8")
const grab = (name: string): Array<[string, string]> =>
  JSON.parse("[" + SRC.split(`export const ${name}`)[1]!.split("= [")[1]!.split("\n]")[0]!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/,\s*$/, "").trim() + "]")
const QUERIES = [...grab("RESEARCH_PAGE_SET"), ...grab("RESEARCH_PAGE_EXTRA")]

type Feature = "document_generation" | "contract_generation" | "document_analysis" | "case_prediction"
const FEATURES: Array<{ f: Feature; k: number }> = [
  { f: "document_generation", k: 6 },
  { f: "contract_generation", k: 7 },
  { f: "document_analysis", k: 8 },
  { f: "case_prediction", k: 8 },
]

async function main() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  await db.query("SET default_transaction_read_only = on")
  const runs: any[] = []
  for (const [query, jur] of QUERIES) {
    for (const { f, k } of FEATURES) {
      const res =
        f === "case_prediction"
          ? await retrievePredictionLegalContext(query, jur, { categoryMode: "hint", k })
          : await rag.retrieveLegalContext(query, jur, { categoryMode: "hint", k })
      const chunks = res.chunks as any[]
      const block: string = f === "contract_generation" ? res.contextBlock : rag.formatLegalChunksBody(chunks)
      const stored = new Map<string, { text: string; text_local: string | null }>()
      if (chunks.length) {
        const r = await db.query("select id, text, text_local from legal_articles where id = any($1)", [chunks.map((c) => c.id)])
        for (const row of r.rows) stored.set(row.id, row)
      }
      const perChunk = chunks.map((c, i) => {
        const full = rag.legislationChunkText(c) as string
        const fromDb = stored.get(c.id)
        const dbFull = fromDb ? (rag.legislationChunkText(fromDb) as string) : null
        const inBlock = block.includes(full)
        let charsInBlock = full.length
        if (!inBlock) {
          // the cap cut it: count how much of its start made it in
          let n = full.length
          while (n > 0 && !block.includes(full.slice(0, n))) n = Math.floor(n * 0.9)
          charsInBlock = n
        }
        return { rank: i + 1, id: c.id, law: String(c.law_name_local).slice(0, 60), art: c.article_num, stored: dbFull?.length ?? null, sameAsDb: dbFull === full, inPrompt: charsInBlock, complete: inBlock }
      })
      const truncated = block.length > rag.MAX_CONTEXT_CHARS
      runs.push({
        query, jurisdiction: jur, feature: f, chunks: chunks.length, blockChars: block.length, truncated,
        statuteCharsStored: perChunk.reduce((a, c) => a + (c.stored ?? 0), 0),
        incompleteChunks: perChunk.filter((c) => !c.complete).length,
        minChunkChars: perChunk.length ? Math.min(...perChunk.map((c) => c.inPrompt)) : null,
        allSameAsDb: perChunk.every((c) => c.sameAsDb),
        perChunk,
      })
      console.error(`${f.padEnd(20)} ${`${query}|${jur}`.slice(0, 50).padEnd(50)} chunks ${String(chunks.length).padStart(2)} block ${String(block.length).padStart(6)} ${truncated ? "CAP" : "   "} incomplete ${perChunk.filter((c) => !c.complete).length} sameAsDb ${perChunk.every((c) => c.sameAsDb)}`)
    }
  }
  await db.end()
  fs.writeFileSync(MISS, JSON.stringify(extra))
  const file = path.join(OUT, "prompt-statute-text-2026-12-03.json")
  if (fs.existsSync(file)) throw new Error("refusing to overwrite " + file)
  fs.writeFileSync(file, JSON.stringify(runs, null, 1))
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
