/**
 * Follow-up, read-only.
 * 1. FBiH otkaz rank of the two ids that disagreed with the 9 Nov log.
 * 2. vrijednost with a harness vector deadline under the measured 876ms,
 *    production 40s constant left alone.
 */
import path from "path"
import dotenv from "dotenv"

dotenv.config({ path: path.join("scripts", "outreach", ".env") })
dotenv.config({ path: ".env.local" })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"

const LOGGED_TENTH = "f912c800-a535-4785-9554-aad882f2f37c"
const LIVE_TENTH = "b8042332-4722-4c00-841e-595bd861889c"

async function main(): Promise<void> {
  const { matchLegalArticles, abandonedArmsForTiming } = await import(
    "../lib/legalRag"
  )
  const production = {
    category: null as string | null,
    matchCount: 11,
    keywordRpcLimit: 100,
    similarityThreshold: 0.25,
    retryIfEmpty: true,
    applyActTypePenalty: true,
  }

  const fbih = await matchLegalArticles({
    query: "otkaz ugovora o radu",
    jurisdiction: "bih_fbih",
    ...production,
  })
  const ranked = fbih.chunks.map((chunk, index) => ({
    rank: index + 1,
    id: chunk.id,
    similarity: Number(chunk.similarity.toFixed(4)),
    article: chunk.article_num,
    channel: chunk.matchChannel ?? null,
  }))

  const started = Date.now()
  const trip = await matchLegalArticles({
    query: "vrijednost",
    jurisdiction: "serbia",
    ...production,
    rpcTimeoutMs: 400,
  })
  const arms = abandonedArmsForTiming("statute", trip.timing)

  console.log(
    JSON.stringify(
      {
        fbih: {
          incomplete: abandonedArmsForTiming("statute", fbih.timing).length > 0,
          loggedTenthRank:
            ranked.find((row) => row.id === LOGGED_TENTH)?.rank ?? null,
          liveTenth: ranked.find((row) => row.id === LIVE_TENTH) ?? null,
          top12: ranked.slice(0, 12),
        },
        vrijednostHarness: {
          harnessVectorMs: 400,
          productionUnfilteredRaceMs: 40000,
          wallMs: Date.now() - started,
          chunks: trip.chunks.length,
          incomplete: arms.length > 0,
          arms,
          vectorFailed: trip.timing.vectorFailed === true,
          vectorError: trip.timing.vectorError ?? null,
          keywordMs: trip.timing.keywordMs,
          keywordTimedOut: trip.timing.keywordTimedOut,
          vectorRpcMs: trip.timing.vectorRpcMs,
          totalMs: trip.timing.totalMs,
          keptKeywordRows:
            trip.chunks.length > 0 && trip.timing.keywordMs > 0,
        },
      },
      null,
      2,
    ),
  )
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exit(1)
})
