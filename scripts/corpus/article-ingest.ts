/**
 * Cut downloaded law files into article rows for legal_articles.
 *
 * Per act: the file body is split by chunkText only as the cutter's input,
 * runLaw finds the article headings with the jurisdiction's options, and
 * buildInsert drops exact and prefix duplicates, numbers parts and sets
 * is_excerpt from the commencement phrases. An act the cutter does not keep
 * is refused with its reason: no chunk rows, no invented article numbers.
 *
 * Reads files only. No database access, no embedding.
 */
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmdirSync, unlinkSync, writeSync } from "fs"
import os from "os"
import path from "path"

import { runLaw, runOptionsFor } from "./_tmp-a26-run"
import { buildInsert } from "./_tmp-a42-build"
import { JURISDICTIONS, type JurisdictionId } from "./jurisdictions"

/** The columns fileToArticles fills for every chunk of one file. */
export type ChunkInput = {
  jurisdiction: string
  law_name: string
  law_name_local: string
  law_category?: string
  article_num: string
  text_local?: string | null
  text: string
  source_url?: string
  effective_date?: string
}

export type ArticleRow = {
  id: string
  jurisdiction: string
  law_name: string
  law_name_local: string
  law_category: string | null
  article_num: string
  paragraph_num: string | null
  amending_act: string | null
  is_excerpt: boolean
  text: string
  text_local: string
  source_url: string | null
  effective_date: string | null
}

export type Refusal = {
  file: string
  title: string
  reason: string
  /** Stored chunks this act would have produced under the old cutter. */
  chunks: number
}

export type CutResult = {
  rows: ArticleRow[]
  keptActs: number
  refused: Refusal[]
}

export type CutFile = {
  file: string
  title: string
  chunks: ChunkInput[]
}

export type RowIdFn = (row: {
  jurisdiction: string
  law_name_local: string
  article_num: string
  paragraph_num?: string | null
  amending_act?: string | null
}, occurrence: number) => string

/** A title that names only the kind of act ("Zakon", "ОДЛУКУ", "РЕШЕЊЕ РЕШЕЊЕ"). */
export function isBareActTitle(title: string): boolean {
  const words = title.split(/\s+/u).filter(Boolean).map((word) => word.toLocaleLowerCase())
  return new Set(words).size <= 1
}

export function isJurisdictionId(value: string): value is JurisdictionId {
  return Object.prototype.hasOwnProperty.call(JURISDICTIONS, value)
}

/** buildInsert prints one JSON line per call; keep it out of the ingest log. */
async function quietly<T>(fn: () => Promise<T>): Promise<T> {
  const write = process.stdout.write.bind(process.stdout)
  process.stdout.write = (() => true) as typeof process.stdout.write
  try {
    return await fn()
  } finally {
    process.stdout.write = write
  }
}

type BuiltRow = {
  law_name_local: string
  article_num: string
  paragraph_num: string | null
  amending_act: string | null
  text_local: string
  is_excerpt: boolean
}

async function buildAct(
  dir: string,
  index: number,
  rows: Array<{ law_name_local: string; article_num: string; paragraph_num: string | null; amending_act: string | null; text_local: string; source_chunk_id: string | null }>,
  phrases: readonly string[],
  useSerbiaNamed: boolean,
): Promise<{ ok: true; rows: BuiltRow[] } | { ok: false; reason: string }> {
  const base = path.join(dir, String(index))
  const paths = {
    articles: `${base}.articles.jsonl`,
    insert: `${base}.insert.jsonl`,
    plan: `${base}.plan.tsv`,
    report: `${base}.report.json`,
    dropped: `${base}.dropped.jsonl`,
  }
  const exitCode = process.exitCode
  const fd = openSync(paths.articles, "wx")
  try {
    for (const row of rows) writeSync(fd, `${JSON.stringify(row)}\n`)
  } finally {
    closeSync(fd)
  }
  try {
    await quietly(() => buildInsert({ ...paths, phrases, useSerbiaNamed, expectedLaws: 1 }))
    if (!existsSync(paths.insert)) {
      const report = existsSync(paths.report) ? (JSON.parse(readFileSync(paths.report, "utf8")) as Record<string, unknown>) : {}
      const failed = ["unique_article", "unique_article_text", "empty_text", "missing_chunks", "order_breaks", "missing_excerpt", "hash_dupes", "singleton_numbered_articles"]
        .filter((key) => Number(report[key] ?? 0) > 0)
      if (Array.isArray(report.exceptions) && report.exceptions.length > 0) failed.push("named-exception")
      return { ok: false, reason: `build-gate:${failed.join("+") || "unknown"}` }
    }
    const built = readFileSync(paths.insert, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as BuiltRow)
    return { ok: true, rows: built }
  } finally {
    // buildInsert sets exitCode when a gate fails; that is this act's refusal, not the run's.
    process.exitCode = exitCode
    // Only the files this call created, by exact path.
    for (const file of Object.values(paths)) if (existsSync(file)) unlinkSync(file)
  }
}

/**
 * Cut one jurisdiction's files. Titles used by more than one file in the
 * run, and bare act-type titles, are refused before cutting: rows are keyed
 * by title, so two acts under one title would overwrite each other.
 */
export async function cutJurisdiction(
  jurisdiction: JurisdictionId,
  files: CutFile[],
  rowId: RowIdFn,
): Promise<CutResult> {
  const cfg = JURISDICTIONS[jurisdiction]
  const options = runOptionsFor(cfg.headings, cfg.serbiaExtensions)
  const refused: Refusal[] = []
  const titleCount = new Map<string, number>()
  for (const file of files) titleCount.set(file.title, (titleCount.get(file.title) ?? 0) + 1)

  const rows: ArticleRow[] = []
  let keptActs = 0
  const dir = mkdtempSync(path.join(os.tmpdir(), `article-ingest-${jurisdiction}-`))
  try {
    for (const [index, file] of files.entries()) {
      if (index > 0 && index % 1000 === 0) {
        // eslint-disable-next-line no-console
        console.log(`✂ ${jurisdiction}: ${index}/${files.length} acts cut`)
      }
      const refuse = (reason: string) => refused.push({ file: file.file, title: file.title, reason, chunks: file.chunks.length })
      if (isBareActTitle(file.title)) {
        refuse("bare-title")
        continue
      }
      if ((titleCount.get(file.title) ?? 0) > 1) {
        refuse("title-shared")
        continue
      }
      const chunks = file.chunks.map((chunk) => ({
        id: `${index}:${chunk.article_num}`,
        article_num: chunk.article_num,
        text_local: chunk.text_local ?? chunk.text,
      }))
      let result
      try {
        result = runLaw(file.title, chunks, options)
      } catch (error) {
        refuse(`cutter-error:${error instanceof Error ? error.message.slice(0, 80) : String(error)}`)
        continue
      }
      if (!result.kept) {
        refuse(result.reason)
        continue
      }
      if (result.skip) {
        refuse(`skip:${result.skip}`)
        continue
      }
      if (result.rows.length === 0) {
        refuse("no-rows")
        continue
      }
      const built = await buildAct(dir, index, result.rows, cfg.commencementPhrases, cfg.useSerbiaNamed)
      if ("reason" in built) {
        refuse(built.reason)
        continue
      }
      const meta = file.chunks[0]!
      const occurrences = new Map<string, number>()
      for (const row of built.rows) {
        const key = [row.article_num, row.paragraph_num ?? "", row.amending_act ?? ""].join("\u0000")
        const occurrence = (occurrences.get(key) ?? 0) + 1
        occurrences.set(key, occurrence)
        const identity = {
          jurisdiction,
          law_name_local: file.title,
          article_num: row.article_num,
          paragraph_num: row.paragraph_num ?? null,
          amending_act: row.amending_act ?? null,
        }
        rows.push({
          id: rowId(identity, occurrence),
          ...identity,
          law_name: meta.law_name,
          law_category: meta.law_category ?? null,
          is_excerpt: row.is_excerpt,
          text: row.text_local,
          text_local: row.text_local,
          source_url: meta.source_url ?? null,
          effective_date: meta.effective_date ?? null,
        })
      }
      keptActs += 1
    }
  } finally {
    // Empty by now; rmdirSync without recursion fails rather than follow anything.
    try {
      rmdirSync(dir)
    } catch {
      /* left behind for inspection */
    }
  }
  return { rows, keptActs, refused }
}
