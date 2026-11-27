/**
 * Embed the Slovenia slice. No database write.
 * Credential: OPENAI_API_KEY, by name only.
 *
 *   --insert <file>  embed this insert file instead of slovenia-slice-insert.jsonl
 *   --out <file>     write vectors here instead of slovenia-slice-embeddings.jsonl
 *   --resume <file>  a partial vectors file from a run that stopped. Its lines are
 *                    checked against the insert file and copied to --out, then
 *                    embedding continues after the last one. The partial file is
 *                    left as it is.
 */
import { createReadStream, existsSync } from "fs"
import { createWriteStream } from "fs"
import { createInterface } from "readline"
import path from "path"
import dotenv from "dotenv"
import OpenAI from "openai"
import { embeddingInput } from "./_tmp-serbia-phase3.ts"

dotenv.config({ path: path.resolve(__dirname, "../outreach/.env"), quiet: true })
dotenv.config({ path: path.resolve(__dirname, "../../.env.local"), quiet: true })

function flag(name: string): string | null {
  const index = process.argv.indexOf(name)
  if (index < 0) return null
  const value = process.argv[index + 1]
  if (!value) throw new Error(`missing value for ${name}`)
  return value
}

const INSERT = path.resolve(flag("--insert") ?? path.resolve(__dirname, "../out/slovenia-slice-insert.jsonl"))
const OUT = path.resolve(flag("--out") ?? path.resolve(__dirname, "../out/slovenia-slice-embeddings.jsonl"))
const RESUME = flag("--resume") ? path.resolve(flag("--resume")!) : null
const MODEL = "text-embedding-3-small"
const DIMS = 1536

type Row = {
  law_name_local: string
  article_num: string
  paragraph_num: string | null
  amending_act: string | null
  text_local: string
  source_chunk_id: string | null
  is_excerpt: boolean
}

function goodVector(value: unknown): value is number[] {
  if (!Array.isArray(value) || value.length !== DIMS) return false
  let nonzero = false
  for (const item of value) {
    if (typeof item !== "number" || !Number.isFinite(item)) return false
    if (item !== 0) nonzero = true
  }
  return nonzero
}

function statusOf(error: unknown): number {
  if (error && typeof error === "object" && "status" in error) return Number(error.status)
  return 0
}

async function main(): Promise<void> {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is missing")
  if (existsSync(OUT)) throw new Error(`refusing to overwrite ${OUT}`)
  const rows: Row[] = []
  const rl = createInterface({ input: createReadStream(INSERT, { encoding: "utf8" }), crlfDelay: Infinity })
  for await (const line of rl) {
    if (line) rows.push(JSON.parse(line) as Row)
  }
  const client = new OpenAI()
  const out = createWriteStream(OUT, { encoding: "utf8" })
  let billed = 0
  let start = 0
  if (RESUME) {
    if (RESUME === OUT) throw new Error("--resume and --out must be different files")
    const partial = createInterface({ input: createReadStream(RESUME, { encoding: "utf8" }), crlfDelay: Infinity })
    for await (const line of partial) {
      if (!line) continue
      const saved = JSON.parse(line) as { index: number; law_name_local: string; article_num: string; paragraph_num: string | null; embedding: unknown }
      const row = rows[start]
      if (
        saved.index !== start || !row || saved.law_name_local !== row.law_name_local ||
        saved.article_num !== row.article_num || saved.paragraph_num !== row.paragraph_num || !goodVector(saved.embedding)
      ) {
        throw new Error(`resume file line ${start} does not match the insert file`)
      }
      if (!out.write(`${line}\n`)) await new Promise<void>((resolve) => out.once("drain", () => resolve()))
      start += 1
    }
    if (start % 32 !== 0 && start !== rows.length) throw new Error(`resume file ends inside a batch at ${start}`)
    process.stderr.write(`resumed ${start}/${rows.length}\n`)
  }
  for (let i = start; i < rows.length; i += 32) {
    const batch = rows.slice(i, i + 32)
    let data: OpenAI.Embeddings.CreateEmbeddingResponse | null = null
    let last: unknown
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      try {
        data = await client.embeddings.create({
          model: MODEL,
          input: batch.map((row) => embeddingInput(row.law_name_local, row.article_num, row.paragraph_num, row.text_local)),
        })
        break
      } catch (error) {
        last = error
        const status = statusOf(error)
        if (attempt === 8 || (status !== 0 && status !== 429 && status < 500)) throw error
        await new Promise((resolve) => setTimeout(resolve, Math.min(60_000, 1000 * 2 ** attempt)))
      }
    }
    if (!data || data.data.length !== batch.length) throw new Error(last instanceof Error ? last.message : "batch length mismatch")
    billed += data.usage?.total_tokens ?? 0
    const ordered = [...data.data].sort((a, b) => a.index - b.index)
    for (let j = 0; j < ordered.length; j += 1) {
      const vector = ordered[j]!
      if (vector.index !== j || !goodVector(vector.embedding)) throw new Error(`bad vector at ${i + j}`)
      const row = batch[j]!
      const line = JSON.stringify({
        index: i + j,
        law_name_local: row.law_name_local,
        article_num: row.article_num,
        paragraph_num: row.paragraph_num,
        amending_act: row.amending_act,
        source_chunk_id: row.source_chunk_id,
        embedding: vector.embedding,
      })
      if (!out.write(`${line}\n`)) await new Promise<void>((resolve) => out.once("drain", () => resolve()))
    }
    process.stderr.write(`embedded ${Math.min(i + 32, rows.length)}/${rows.length}\n`)
  }
  await new Promise<void>((resolve, reject) => {
    out.end(() => resolve())
    out.on("error", reject)
  })
  process.stdout.write(`${JSON.stringify({ rows: rows.length, resumed_rows: start, billed_tokens: billed, model: MODEL, dims: DIMS })}\n`)
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "failed"
  process.stderr.write(`${message.includes("://") ? "failed" : message}\n`)
  process.exit(1)
})
