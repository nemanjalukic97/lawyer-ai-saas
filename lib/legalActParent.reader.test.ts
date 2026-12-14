/**
 * Research-page reader: implementing acts come from one service-role RPC per
 * statute, never from a DATABASE_URL pool.
 * Run: npx tsx --test lib/legalActParent.reader.test.ts
 */
import assert from "node:assert/strict"
import test, { mock } from "node:test"

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:54321"
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test-key-not-used"
delete process.env.DATABASE_URL

type RpcResult = { data: unknown; error: { message: string; code?: string } | null }

async function load() {
  const admin = await import("./supabase/admin")
  const parent = await import("./legalActParent")
  return { admin, parent }
}

const STATUTE = "ЗАКОН о привредним друштвима"

test("one RPC per statute; order, top six and total as before; no DATABASE_URL", async () => {
  const { admin, parent } = await load()
  const calls: Array<{ fn: string; args: unknown }> = []
  const children = Array.from({ length: 8 }, (_, i) => ({ name: `Правилник ${String.fromCharCode(1072 + i)}`, rows: i % 3 }))
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (fn: string, args: unknown): Promise<RpcResult> => {
    calls.push({ fn, args })
    return { data: children, error: null }
  })
  try {
    const groups = await parent.lookupImplementingActs([
      { jurisdiction: "serbia", law_name_local: STATUTE },
      { jurisdiction: "serbia", law_name_local: ` ${STATUTE} ` },
    ])
    assert.deepEqual(calls, [
      { fn: "legal_implementing_acts", args: { p_jurisdiction: "serbia", p_statute: STATUTE } },
    ])
    assert.equal(groups.length, 1)
    const group = groups[0]!
    assert.equal(group.statute, STATUTE)
    assert.equal(group.total, 8)
    assert.equal(group.top.length, parent.IMPLEMENTING_ACTS_TOP)
    const expected = [...children].sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name))
    assert.deepEqual(group.acts, expected)
    assert.deepEqual(group.top, expected.slice(0, parent.IMPLEMENTING_ACTS_TOP))
  } finally {
    rpc.mock.restore()
  }
})

test("a statute with no children yields no group", async () => {
  const { admin, parent } = await load()
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (): Promise<RpcResult> => ({ data: [], error: null }))
  try {
    assert.deepEqual(await parent.lookupImplementingActs([{ jurisdiction: "serbia", law_name_local: STATUTE }]), [])
  } finally {
    rpc.mock.restore()
  }
})

test("an RPC failure throws, so the route's catch keeps the results", async () => {
  const { admin, parent } = await load()
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (): Promise<RpcResult> => ({
    data: null,
    error: { message: "canceling statement due to statement timeout", code: "57014" },
  }))
  try {
    await assert.rejects(
      parent.lookupImplementingActs([{ jurisdiction: "serbia", law_name_local: STATUTE }]),
      /statement timeout/,
    )
  } finally {
    rpc.mock.restore()
  }
})

// Last: a missing function switches the module to no-op for the process.
test("a missing function no-ops instead of failing every request", async () => {
  const { admin, parent } = await load()
  let calls = 0
  const rpc = mock.method(admin.supabaseAdmin, "rpc", async (): Promise<RpcResult> => {
    calls += 1
    return { data: null, error: { message: "Could not find the function public.legal_implementing_acts", code: "PGRST202" } }
  })
  try {
    assert.deepEqual(await parent.lookupImplementingActs([{ jurisdiction: "serbia", law_name_local: STATUTE }]), [])
    assert.deepEqual(await parent.lookupImplementingActs([{ jurisdiction: "serbia", law_name_local: STATUTE }]), [])
    assert.equal(calls, 1)
  } finally {
    rpc.mock.restore()
  }
})
