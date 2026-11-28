/**
 * Read-only check of the research statute path.
 * Production arguments: matchCount 11, threshold 0.25, retry on,
 * act-type penalty on, keywordRpcLimit 100.
 * Does not write usage or search logs. IDF persist is disabled.
 */
import path from "path"
import dotenv from "dotenv"

dotenv.config({ path: path.join("scripts", "outreach", ".env") })
dotenv.config({ path: ".env.local" })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"

type Spec = {
  id: string
  query: string
  jurisdiction: string
  baseline: string[] | null
  recallSensitive?: boolean
}

const SEVEN: Spec[] = [
  {
    id: "smesa",
    recallSensitive: true,
    query: "смеша супстанци за производњу опојних дрога",
    jurisdiction: "serbia",
    baseline: [
      "5e17da5c-b1ee-4fef-833b-98ea76baf88a",
      "34e4889b-3b51-436e-93a4-23fb6076fc77",
      "bc29718b-df62-45e4-aba1-d44036d99abc",
      "a84256da-3c4a-4a9f-bfcf-c1db9ff88d9c",
      "0a334fb1-1a39-4003-ad02-fe6601a2921f",
      "411811b0-0971-429c-be24-ef50a6860a96",
      "fbd347a5-76bf-481a-9cc3-e1f43629d3fd",
      "2d64e8c5-0b2b-474c-a11c-bd96391399cd",
      "aaa6fed0-a100-424f-a24a-dc02289cd81c",
      "cde51dc3-af55-4a38-b533-55cbdafc9e41",
    ],
  },
  {
    id: "diskriminacija",
    query: "diskriminacija na radnom mjestu",
    jurisdiction: "serbia",
    baseline: [
      "7b48c7d8-7e46-453a-84d3-2fad98a438e0",
      "7b59bcde-49f0-4e01-aa04-16096d28b026",
      "66cad946-8c69-4681-8d89-6e59fd07a8d3",
      "8a02f2f1-788c-4d34-ac80-e369597cf2a2",
      "2a54d737-ddb1-4f61-90cb-194b54d1e021",
      "a9348d43-640f-44cd-bf54-f9d6001acbca",
      "ab66436f-d20f-49cd-85a4-6490f9d42c64",
      "473ea7a6-872d-49ec-91e9-8f8c2a9355ad",
      "724822ed-3f77-4266-b9fc-10a6a33cb4f6",
      "85912bfe-ae07-4e49-9e7c-07f635d12974",
    ],
  },
  {
    id: "otkaz-serbia",
    query: "otkaz ugovora o radu",
    jurisdiction: "serbia",
    baseline: [
      "50b1a3c9-1be3-441f-993d-b0814206fbb1",
      "ee72c396-262c-48bf-864a-60a860b221f6",
      "a73a3828-36a7-408b-8538-3139daacc72d",
      "0b79d1c1-6ee7-41c7-bb7a-d6ca28e9d33d",
      "73cfe7dc-0902-4058-ad52-3b1324893bc6",
      "e8a977d6-f38b-40d4-b1fd-5b7b3131954d",
      "55cbb9c6-37a3-48ee-abfa-8d6abeb2ed15",
      "94f5a7c6-34d9-40ae-8a88-6cdc6e49069a",
      "79c7de9d-d91c-4414-939f-d952ce0552dd",
      "7c8b177c-4bdb-4011-a4c5-10f358ceb131",
    ],
  },
  {
    id: "otkaz-fbih",
    query: "otkaz ugovora o radu",
    jurisdiction: "bih_fbih",
    baseline: [
      "c3f4ae1b-5ab3-4150-909d-87747590e1e8",
      "49b47b7c-c13a-4104-a3d3-f3c3d766eade",
      "97bee72b-f7ee-48ca-a78e-b8af5c644552",
      "d7ccf3d4-31a6-4f99-ac46-e55aeb9bef67",
      "9423fa6d-15b6-4135-afc0-11978015f437",
      "c78080df-e883-415c-8e86-25b07ce25b72",
      "43a19029-a36c-409d-a572-14c90cc5a9df",
      "28a90fd4-fdba-40fa-b60c-fab971b6a400",
      "68a6cd48-eede-43c0-9842-73f29146c782",
      "b8042332-4722-4c00-841e-595bd861889c",
    ],
  },
  {
    id: "resenje-serbia",
    recallSensitive: true,
    query: "rešenje o izvršenju",
    jurisdiction: "serbia",
    baseline: [
      "1ac1ab8b-849f-4ab9-94da-82a52ffaee14",
      "13cb4fa5-17ed-4af5-8398-b1eaed80d62c",
      "12d30c79-8733-4e3a-a639-7bb28f562cad",
      "19559867-6ef9-45d8-b2d9-fa98b3e66672",
      "18d6b674-e7ee-4665-854d-147ab3b4bcec",
      "35467810-649f-484b-a822-a05165dac7c0",
      "1fe5dd9a-2a2a-4f3b-9cde-7b8160e8730d",
      "0a770f10-29f1-4fd6-9a08-db858285a747",
      "1e8f692d-c84c-4047-8ec5-607b2d7452a8",
      "2b14826a-3baf-4f02-ab6c-4a4f95f3b08c",
    ],
  },
  {
    id: "rjesenje-fbih",
    query: "rješenje o izvršenju",
    jurisdiction: "bih_fbih",
    baseline: [
      "0dba6cdd-131f-4d2f-a900-766f8ac2f390",
      "0f6de8b9-d154-4771-83b7-7f5f0847723c",
      "1ec55126-48fc-4a15-83d7-0b11087d201b",
      "2798d729-3252-4f9f-9ce6-575f12d8c69d",
      "282e3c5d-e41c-4e32-a8b7-fcc347b5c811",
      "20bac6e0-e031-49b5-a9d0-f3a76ee65a17",
      "2f8da2ad-24fc-4f0d-90a9-a71668a5e3c4",
      "0cd0f08f-fa2e-455a-b3ec-092ad37ccc38",
      "1e9683f4-74c9-42ca-8c35-79186b2ac533",
      "0b21bc3c-997f-484a-9b39-22124b30ef51",
    ],
  },
  {
    id: "svjedok",
    query: "svjedok na sudu",
    jurisdiction: "serbia",
    baseline: [
      "61483e46-f85f-4a32-865c-5ab18522a581",
      "2b1bcb76-2fa3-4b6c-a56c-f01fa0b5f25e",
      "3efd5394-73b3-4cfc-b235-05802f4562c1",
      "bd922eff-9abc-48fa-90ae-034aa9fc57bc",
      "8ebe6ffb-0991-44a3-b30b-ee5dcc79aa3f",
      "caa521bd-b9f9-4be8-9032-fb97ee4454c5",
      "961fbc1c-0fcd-491d-bdaa-716669048917",
      "ab799acc-7d4e-4c8d-b3d7-034566be8b29",
      "cf6d2621-9408-41e3-83b0-2ebb03b65e81",
      "da428e9a-37ac-4b95-8cbd-09d580815681",
    ],
  },
]

// Recall-sensitive queries. At ivfflat.probes = 8 these lost rows that never
// entered the vector candidate set at all: smesa lost its exact #1 (Serbia),
// resenje-serbia lost 4 of its exact top ten, uvjetna osuda lost its #1
// (FBiH), nasljeđivanje lost 5 of 10 (FBiH), and the Slovenian limitation
// query lost all 10. A check that only compares ordering against a baseline
// recorded under the same probes cannot see this: the missing article is
// absent from both. These fail first when the candidate set is too small.
// smesa and resenje-serbia are in SEVEN above, marked recallSensitive.
const RECALL_SENSITIVE: Spec[] = [
  {
    id: "uvjetna-osuda-fbih",
    query: "uvjetna osuda",
    jurisdiction: "bih_fbih",
    baseline: null,
    recallSensitive: true,
  },
  {
    id: "nasljedjivanje-fbih",
    query: "nasljeđivanje po zakonu",
    jurisdiction: "bih_fbih",
    baseline: null,
    recallSensitive: true,
  },
  {
    id: "zastaranje-slovenia",
    query: "zastaranje odškodninske terjatve za povrnitev škode",
    jurisdiction: "slovenia",
    baseline: null,
    recallSensitive: true,
  },
]

async function main(): Promise<void> {
  const { matchLegalArticles, abandonedArmsForTiming } = await import(
    "../lib/legalRag"
  )
  const { supabaseAdmin } = await import("../lib/supabase/admin")

  const production = {
    category: null as string | null,
    matchCount: 11,
    keywordRpcLimit: 100,
    similarityThreshold: 0.25,
    retryIfEmpty: true,
    applyActTypePenalty: true,
  }

  const seven = []
  for (const spec of [...SEVEN, ...RECALL_SENSITIVE]) {
    const started = Date.now()
    const result = await matchLegalArticles({
      query: spec.query,
      jurisdiction: spec.jurisdiction,
      ...production,
    })
    const ids = result.chunks.slice(0, 10).map((chunk) => chunk.id)
    const arms = abandonedArmsForTiming("statute", result.timing)
    const sameOrder =
      spec.baseline == null
        ? null
        : ids.length === spec.baseline.length &&
          ids.every((id, index) => id === spec.baseline![index])
    seven.push({
      id: spec.id,
      jurisdiction: spec.jurisdiction,
      recallSensitive: spec.recallSensitive === true,
      wallMs: Date.now() - started,
      chunks: result.chunks.length,
      top: ids,
      sameOrder,
      incomplete: arms.length > 0,
      arms,
      vectorFailed: result.timing.vectorFailed === true,
      vectorError: result.timing.vectorError ?? null,
      keywordMs: result.timing.keywordMs,
      vectorRpcMs: result.timing.vectorRpcMs,
      totalMs: result.timing.totalMs,
    })
    console.error(
      JSON.stringify({
        phase: "seven",
        id: spec.id,
        wallMs: Date.now() - started,
        sameOrder,
        incomplete: arms.length > 0,
      }),
    )
  }

  const admin = supabaseAdmin as unknown as {
    rpc: (fn: string, args: Record<string, unknown>, opts?: unknown) => {
      abortSignal: (signal: AbortSignal) => Promise<{
        data: unknown
        error: { message: string } | null
      }>
    }
  }
  const original = admin.rpc.bind(admin)
  admin.rpc = (fn, args, opts) => {
    if (fn === "match_legal_articles") {
      return original(fn, { ...args, query_embedding: [0.01] }, opts)
    }
    return original(fn, args, opts)
  }

  let discard: Record<string, unknown>
  try {
    const started = Date.now()
    const result = await matchLegalArticles({
      query: "otkaz ugovora o radu",
      jurisdiction: "serbia",
      ...production,
    })
    const timing = result.timing
    const zeroed =
      timing.embedMs === 0 &&
      timing.vectorRpcMs === 0 &&
      timing.keywordMs === 0 &&
      timing.totalMs === 0
    discard = {
      wallMs: Date.now() - started,
      chunks: result.chunks.length,
      keywordChannels: result.chunks
        .slice(0, 8)
        .map((chunk) => chunk.matchChannel ?? null),
      vectorFailed: timing.vectorFailed === true,
      vectorError: timing.vectorError ?? null,
      keywordMs: timing.keywordMs,
      vectorRpcMs: timing.vectorRpcMs,
      totalMs: timing.totalMs,
      zeroedTiming: zeroed,
      keptKeywordRows: result.chunks.length > 0 && timing.keywordMs > 0,
    }
  } finally {
    admin.rpc = original
  }
  console.error(JSON.stringify({ phase: "discard", ...discard }))

  const tripStarted = Date.now()
  const trip = await matchLegalArticles({
    query: "vrijednost",
    jurisdiction: "serbia",
    ...production,
  })
  const tripArms = abandonedArmsForTiming("statute", trip.timing)
  const vrijednost = {
    wallMs: Date.now() - tripStarted,
    chunks: trip.chunks.length,
    incomplete: tripArms.length > 0,
    arms: tripArms,
    vectorFailed: trip.timing.vectorFailed === true,
    vectorError: trip.timing.vectorError ?? null,
    keywordMs: trip.timing.keywordMs,
    keywordTimedOut: trip.timing.keywordTimedOut,
    vectorRpcMs: trip.timing.vectorRpcMs,
    totalMs: trip.timing.totalMs,
  }
  console.error(JSON.stringify({ phase: "vrijednost", ...vrijednost }))

  console.log(JSON.stringify({ seven, discard, vrijednost }, null, 2))
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exit(1)
})
