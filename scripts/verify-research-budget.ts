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
  /**
   * Recall-sensitive specs. Where each item is checked depends on its kind.
   *
   * kind "answer": an article identified by reading the text as the one
   * that answers the query. Never a row chosen because it is the nearest
   * vector: the nearest vector was wrong for three of these queries.
   * Checked on page 1 of what the research route shows: the route's merge
   * (best row per legalArticleMergeKey, compareLegalChunks), its relevance
   * tier split, then the first DEFAULT_LIMIT (10) primary rows. Fails if the
   * answer is not there. That is what a lawyer sees.
   *
   * kind "canary": an exact-top-ten row kept only because it dropped out of
   * the candidates at ivfflat.probes 8. It is not claimed to answer anything.
   * Checked on the vector candidates (the rows match_legal_articles returned
   * to this call), because vector recall is what it guards.
   */
  mustInclude?: Array<{ id: string; label: string; kind: "answer" | "canary" }>
}

const SEVEN: Spec[] = [
  {
    id: "smesa",
    query: "смеша супстанци за производњу опојних дрога",
    jurisdiction: "serbia",
    baseline: null,
    mustInclude: [
      // The definitions article ("1а) смеша је мешавина или раствор две или
      // више супстанци; ..."). Its article_num is EMPTY in legal_articles, so
      // it cannot be matched or cited by article number: matched here by id
      // only. The empty article_num is itself a defect: a lawyer cannot cite
      // the row. The previous target, čl. 35, was the nearest vector and is
      // the law's entry-into-force clause.
      {
        id: "411811b0-0971-429c-be24-ef50a6860a96",
        label: "Закон о супстанцама које се користе у недозвољеној производњи опојних дрога и психотропних супстанци, definitions (article_num empty)",
        kind: "answer",
      },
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
    // Re-recorded 2026-11-30 for the statute stem bonus 0.27 (option d). Page read:
    // neutral (ZR 271 in, ZR 188 out; ZR 185 rises to 2nd).
    baseline: [
      "50b1a3c9-1be3-441f-993d-b0814206fbb1",
      "a73a3828-36a7-408b-8538-3139daacc72d",
      "ee72c396-262c-48bf-864a-60a860b221f6",
      "0b79d1c1-6ee7-41c7-bb7a-d6ca28e9d33d",
      "73cfe7dc-0902-4058-ad52-3b1324893bc6",
      "79c7de9d-d91c-4414-939f-d952ce0552dd",
      "7c8b177c-4bdb-4011-a4c5-10f358ceb131",
      "ddc4d2aa-c2b1-4309-b4e7-d2f04296aafd",
      "e8a977d6-f38b-40d4-b1fd-5b7b3131954d",
      "55cbb9c6-37a3-48ee-abfa-8d6abeb2ed15",
    ],
  },
  {
    id: "otkaz-fbih",
    query: "otkaz ugovora o radu",
    jurisdiction: "bih_fbih",
    // Re-recorded 2026-11-30 for the statute stem bonus 0.27 (option d). Page read:
    // neutral (same ten articles; 97 and 107 rise, 74 and 102 fall).
    baseline: [
      "c3f4ae1b-5ab3-4150-909d-87747590e1e8",
      "49b47b7c-c13a-4104-a3d3-f3c3d766eade",
      "9423fa6d-15b6-4135-afc0-11978015f437",
      "c78080df-e883-415c-8e86-25b07ce25b72",
      "97bee72b-f7ee-48ca-a78e-b8af5c644552",
      "d7ccf3d4-31a6-4f99-ac46-e55aeb9bef67",
      "43a19029-a36c-409d-a572-14c90cc5a9df",
      "28a90fd4-fdba-40fa-b60c-fab971b6a400",
      "68a6cd48-eede-43c0-9842-73f29146c782",
      "b8042332-4722-4c00-841e-595bd861889c",
    ],
  },
  {
    id: "resenje-serbia",
    query: "rešenje o izvršenju",
    jurisdiction: "serbia",
    baseline: null,
    mustInclude: [
      // čl. 40: the basis on which a rešenje o izvršenju is issued.
      // čl. 66: what a rešenje o izvršenju contains. The previous target,
      // čl. 57, was the nearest vector: a narrow rule on several enforcement
      // means within one rešenje.
      {
        id: "5fa2f73f-f18f-4591-8b90-dc833d80093f",
        label: "ЗАКОН о извршењу и обезбеђењу čl. 40",
        kind: "answer",
      },
      {
        id: "8c92c77e-a7b5-410f-939b-55cd44ae148a",
        label: "ЗАКОН о извршењу и обезбеђењу čl. 66",
        kind: "answer",
      },
      {
        id: "ee03b203-a521-4fa2-8bd1-f2be7f6d74e3",
        label: "ПРАВИЛНИК о стручном усавршавању јавних извршитеља čl. 5 (exact #3, lost at probes 8)",
        kind: "canary",
      },
    ],
  },
  {
    id: "rjesenje-fbih",
    query: "rješenje o izvršenju",
    jurisdiction: "bih_fbih",
    // Re-recorded 2026-11-30 for the statute stem bonus 0.27 (option d). Same ten
    // articles as before, in a marginally worse order, accepted: ZUP čl. 275
    // (administrative procedure, another field) rises to 3rd and ZIP čl. 50 (the
    // objection against a rešenje) falls to 10th.
    baseline: [
      "0dba6cdd-131f-4d2f-a900-766f8ac2f390",
      "0f6de8b9-d154-4771-83b7-7f5f0847723c",
      "2798d729-3252-4f9f-9ce6-575f12d8c69d",
      "1ec55126-48fc-4a15-83d7-0b11087d201b",
      "2f8da2ad-24fc-4f0d-90a9-a71668a5e3c4",
      "282e3c5d-e41c-4e32-a8b7-fcc347b5c811",
      "0cd0f08f-fa2e-455a-b3ec-092ad37ccc38",
      "1e9683f4-74c9-42ca-8c35-79186b2ac533",
      "0b21bc3c-997f-484a-9b39-22124b30ef51",
      "20bac6e0-e031-49b5-a9d0-f3a76ee65a17",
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
// resenje-serbia lost 4 of its exact top ten, uvjetna osuda lost 2 (FBiH),
// nasljeđivanje lost 5 of 10 (FBiH), and the Slovenian limitation query lost
// all 10. An ordering check cannot see this: on smesa and resenje-serbia the
// final top ten was the same at 8 and at 24, because keyword ranking and
// reranking decide those lists. So these five carry mustInclude instead of a
// baseline, checked against the vector candidates, not the final rows.
// Where the true vector #1 survived at 8 through the other script's
// embedding, the list also names the highest exact-top-ten article that was
// absent from both scripts' candidates at 8 and present at 24, so the check
// fails at 8. smesa and resenje-serbia are in SEVEN above.
//
// 2026-11-30: the "true vector #1" targets were replaced by the articles that
// answer each query, chosen by reading the text (kind "answer"). For three
// queries the nearest vector was not an answer at all. The exact-top-ten
// canaries stay as kind "canary". zastarelost-serbia was added: its answer is
// not in the vector candidates, so it fails here by design.
const RECALL_SENSITIVE: Spec[] = [
  {
    id: "uvjetna-osuda-fbih",
    query: "uvjetna osuda",
    jurisdiction: "bih_fbih",
    baseline: null,
    mustInclude: [
      {
        id: "773f1884-8ff7-4ea5-b4ec-004a2c2ea098",
        label: "KRIVIČNI ZAKON FEDERACIJE BOSNE I HERCEGOVINE čl. 62",
        kind: "answer",
      },
      {
        id: "7649ac3d-40a9-494c-8807-99da5cd91429",
        label: "KRIVIČNI ZAKON FEDERACIJE BOSNE I HERCEGOVINE čl. 59 (exact #3, lost at probes 8)",
        kind: "canary",
      },
    ],
  },
  {
    id: "nasljedjivanje-fbih",
    query: "nasljeđivanje po zakonu",
    jurisdiction: "bih_fbih",
    baseline: null,
    mustInclude: [
      // čl. 8 opens "NASLJEĐIVANJE NA OSNOVU ZAKONA" and sets the circle of
      // statutory heirs. The previous target, Zakon o stvarnim pravima
      // čl. 244, was the nearest vector: personal servitudes cannot be
      // transferred or inherited.
      {
        id: "7997208c-da7f-45d2-ac96-91126c0209d1",
        label: "Zakon o nasljeđivanju u Federaciji Bosne i Hercegovine čl. 8",
        kind: "answer",
      },
      {
        id: "5b3baa67-b97a-4273-868d-0820350332e0",
        label: "ZAKON O OBLIGACIONIM ODNOSIMA čl. 204 (exact #4, lost at probes 8)",
        kind: "canary",
      },
    ],
  },
  {
    id: "zastaranje-slovenia",
    query: "zastaranje odškodninske terjatve za povrnitev škode",
    jurisdiction: "slovenia",
    baseline: null,
    mustInclude: [
      // Read: three years from knowledge of the damage and the person who
      // caused it, five years from when it arose. It is also the nearest vector.
      {
        id: "cbaf22ee-2a7a-4a1b-96f2-c55f512b659c",
        label: "Zakon o obligacijskih razmerjih (ZOR) čl. 376",
        kind: "answer",
      },
    ],
  },
  {
    id: "zastarelost-serbia",
    query: "zastarelost potraživanja",
    jurisdiction: "serbia",
    baseline: null,
    mustInclude: [
      // The general limitation period. Outside the vector candidates even at
      // an exhaustive scan (cosine 0.38, below the 44th candidate); only the
      // keyword arm finds it. Expected to fail this check until that changes.
      {
        id: "da2d01d6-8c80-4ab7-8f43-b6da81a8d793",
        label: "ЗАКОН о облигационим односима čl. 371",
        kind: "answer",
      },
    ],
  },
]

async function main(): Promise<void> {
  const {
    matchLegalArticles,
    abandonedArmsForTiming,
    compareLegalChunks,
    legalArticleMergeKey,
  } = await import("../lib/legalRag")
  const { splitByRelevanceTier } = await import("../lib/ragThresholds")
  const { supabaseAdmin } = await import("../lib/supabase/admin")
  /** The route's DEFAULT_LIMIT: rows on page 1. */
  const PAGE_SIZE = 10

  const production = {
    category: null as string | null,
    matchCount: 11,
    keywordRpcLimit: 100,
    similarityThreshold: 0.25,
    retryIfEmpty: true,
    applyActTypePenalty: true,
  }

  const admin = supabaseAdmin as unknown as {
    rpc: (fn: string, args: Record<string, unknown>, opts?: unknown) => {
      abortSignal: (signal: AbortSignal) => Promise<{
        data: unknown
        error: { message: string } | null
      }>
    }
  }
  // Record the ids every match_legal_articles call returns, so a
  // recall-sensitive spec can check the vector candidate set itself.
  const candidates = new Set<string>()
  const passthrough = admin.rpc.bind(admin)
  admin.rpc = (fn, args, opts) => {
    const builder = passthrough(fn, args, opts)
    if (fn !== "match_legal_articles") return builder
    return {
      abortSignal: (signal: AbortSignal) =>
        builder.abortSignal(signal).then((res) => {
          for (const row of (res.data ?? []) as Array<{ id: string }>) {
            candidates.add(row.id)
          }
          return res
        }),
    }
  }

  const seven = []
  const missing: Array<{
    id: string
    label: string
    spec: string
    kind: "answer" | "canary"
    finalRank: number | null
  }> = []
  for (const spec of [...SEVEN, ...RECALL_SENSITIVE]) {
    candidates.clear()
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
    // Page 1 as app/api/research/search/route.ts builds it for one
    // jurisdiction: mergeLegalChunks, splitByRelevanceTier, first 10 primary.
    const bestByKey = new Map<string, (typeof result.chunks)[number]>()
    for (const chunk of result.chunks) {
      const key = legalArticleMergeKey(chunk)
      const existing = bestByKey.get(key)
      if (!existing || chunk.similarity > existing.similarity) bestByKey.set(key, chunk)
    }
    const routeSorted = Array.from(bestByKey.values()).sort(compareLegalChunks)
    const page1 = splitByRelevanceTier(routeSorted).primary.slice(0, PAGE_SIZE)
    const presence = (spec.mustInclude ?? []).map((item) => {
      const finalIndex = routeSorted.findIndex((chunk) => chunk.id === item.id)
      const pageIndex = page1.findIndex((chunk) => chunk.id === item.id)
      const inCandidates = candidates.has(item.id)
      const onPage1 = pageIndex >= 0
      return {
        ...item,
        checkedOn: item.kind === "answer" ? "page1" : "candidates",
        pass: item.kind === "answer" ? onPage1 : inCandidates,
        inCandidates,
        onPage1,
        finalRank: finalIndex < 0 ? null : finalIndex + 1,
      }
    })
    for (const item of presence) {
      if (!item.pass) {
        missing.push({ id: item.id, label: item.label, spec: spec.id, kind: item.kind, finalRank: item.finalRank })
      }
    }
    const present = presence.length === 0 ? null : presence.every((item) => item.pass)
    seven.push({
      id: spec.id,
      jurisdiction: spec.jurisdiction,
      present,
      presence,
      candidateRows: candidates.size,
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
        present,
        incomplete: arms.length > 0,
      }),
    )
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

  console.log(JSON.stringify({ seven, discard, vrijednost, missing }, null, 2))
  if (missing.length > 0) {
    for (const item of missing) {
      if (item.kind === "answer") {
        const where = item.finalRank == null ? "not in the final rows" : `final rank ${item.finalRank}`
        console.error(`ANSWER FAIL ${item.spec}: ${item.label} (${item.id}) is not on page 1 (${where})`)
      } else {
        console.error(`RECALL FAIL ${item.spec}: ${item.label} (${item.id}) is not in the vector candidates`)
      }
    }
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exit(1)
})
