/**
 * Parent-name lookup for the ingest linker: one RPC for distinct titles.
 * Run: npx tsx --test lib/legalActParent.names.test.ts
 */
import assert from "node:assert/strict"
import test, { mock } from "node:test"

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321"
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-key-not-used"

type RpcResult = { data: unknown; error: { message: string } | null }

async function load() {
  const admin = await import("./supabase/admin")
  const parent = await import("./legalActParent")
  return { admin, parent }
}

function articleOne(jurisdiction: string, name: string, opening: string) {
  return { jurisdiction, law_name_local: name, article_num: "1", text_local: opening }
}

test("one RPC call per jurisdiction; titles that fold alike stay unresolved", async () => {
  const { admin, parent } = await load()
  const calls: Array<{ fn: string; args: unknown }> = []
  const inserted: unknown[] = []
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (fn: string, args: unknown): Promise<RpcResult> => {
    calls.push({ fn, args })
    return {
      data: ["ZAKON o vodama", "Zakon o vodama", "ЗАКОН о безбедности хране"],
      error: null,
    }
  })
  const from = mock.method(admin.supabaseAdmin, "from", () => {
    const chain = {
      delete: () => chain,
      eq: () => chain,
      insert: async (payload: unknown) => {
        inserted.push(payload)
        return { error: null }
      },
      then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
    }
    return chain
  })
  try {
    await parent.linkIngestedActs([
      articleOne("serbia", "Правилник А", "На основу члана 5. Закона о безбедности хране („Службени гласник РС”), министар доноси"),
      articleOne("serbia", "Pravilnik B", "Na osnovu člana 3. Zakona o vodama (\"Službeni glasnik RS\"), ministar donosi"),
    ])
    assert.equal(calls.length, 1, "the second act reuses the cached names")
    assert.deepEqual(calls[0], { fn: "legal_law_names", args: { p_jurisdiction: "serbia" } })
    const rows = inserted.flat() as Array<{ child_law_name_local: string; parent_law_name_local: string | null }>
    const byChild = new Map(rows.map((r) => [r.child_law_name_local, r.parent_law_name_local]))
    assert.equal(byChild.get("Правилник А"), "ЗАКОН о безбедности хране")
    assert.equal(byChild.get("Pravilnik B"), null, "two stored titles fold to one key: ambiguous")
  } finally {
    rpc.mock.restore()
    from.mock.restore()
  }
})

test("an RPC error throws", async () => {
  const { admin, parent } = await load()
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (): Promise<RpcResult> => ({
    data: null,
    error: { message: "boom" },
  }))
  const from = mock.method(admin.supabaseAdmin, "from", () => {
    const chain = {
      delete: () => chain,
      eq: () => chain,
      then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
    }
    return chain
  })
  try {
    await assert.rejects(
      parent.linkIngestedActs([
        articleOne("croatia", "Pravilnik C", "Na temelju članka 4. Zakona o šumama (\"Narodne novine\"), ministar donosi"),
      ]),
      /boom/,
    )
  } finally {
    rpc.mock.restore()
    from.mock.restore()
  }
})

test("an act with no enabling clause keeps its rows; an act with one is replaced", async () => {
  const { admin, parent } = await load()
  const log: string[] = []
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (): Promise<RpcResult> => ({
    data: ["ЗАКОН о водама"],
    error: null,
  }))
  const from = mock.method(admin.supabaseAdmin, "from", () => {
    let child = ""
    const chain = {
      delete: () => {
        log.push("delete")
        return chain
      },
      eq: (column: string, value: string) => {
        if (column === "child_law_name_local") {
          child = value
          log[log.length - 1] = `delete ${child}`
        }
        return chain
      },
      insert: async (payload: Array<{ child_law_name_local: string }>) => {
        log.push(`insert ${payload[0]?.child_law_name_local}`)
        return { error: null }
      },
      then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
    }
    return chain
  })
  try {
    await parent.linkIngestedActs([
      articleOne("serbia", "Правилник без увода", "Члан 1.\n\nОвим правилником прописују се услови."),
      articleOne("serbia", "Правилник са уводом", "На основу члана 7. Закона о водама („Службени гласник РС”), министар доноси"),
    ])
    assert.deepEqual(log, ["delete Правилник са уводом", "insert Правилник са уводом"])
  } finally {
    rpc.mock.restore()
    from.mock.restore()
  }
})
