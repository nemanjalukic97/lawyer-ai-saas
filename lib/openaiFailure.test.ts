/**
 * What is logged when an OpenAI call fails, what the page says, and how often an email goes out.
 * No network. Run: npx tsx --test lib/openaiFailure.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "openai"

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9"
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test"
const KEY = "sk-proj-PLANTED0123456789KEY"
process.env.OPENAI_API_KEY = KEY
delete process.env.VERCEL_ENV

const api = (status: number, error: object, message?: string) =>
  APIError.generate(status, { error }, message, new Headers({ "x-planted-header": "HEADERSECRET", authorization: `Bearer ${KEY}` }))
/** The body OpenAI returned on 2026-12-22 (scripts/out/gpt-6.2-sol-calls-2026-12-22.jsonl). */
const noCredits = () => api(429, {
  message: "You have no credits remaining. Add credits to continue using the API at https://platform.openai.com/settings/organization/billing/.",
  type: "insufficient_quota", param: null, code: "credit_balance_exhausted",
})

async function captured(fn: () => unknown): Promise<string> {
  const original = console.error
  const lines: string[] = []
  console.error = (...a: unknown[]) => void lines.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "))
  try { await fn() } finally { console.error = original }
  return lines.join("\n")
}

test("each failure gets its own kind; an ordinary 429 is not a billing failure", async () => {
  const { classifyOpenAIFailure } = await import("./openaiFailure")
  const cases: [unknown, string][] = [
    [noCredits(), "quota"],
    [api(429, { message: "Rate limit reached for gpt-4o", type: "tokens", code: "rate_limit_exceeded" }), "rate_limit"],
    [api(401, { message: "Incorrect API key provided: abc", code: "invalid_api_key" }), "auth"],
    [api(403, { message: "Country not supported" }), "auth"],
    [api(404, { message: "The model `gpt-4o` does not exist", code: "model_not_found" }), "model_gone"],
    [api(500, { message: "Server error" }), "provider"],
    [api(400, { message: "bad" }), "bad_request"],
    [new APIConnectionTimeoutError(), "timeout"],
    [new APIUserAbortError(), "timeout"],
    [new APIConnectionError({ message: "Connection error." }), "provider"],
    [new TypeError("x"), "other"],
  ]
  for (const [err, kind] of cases) assert.equal(classifyOpenAIFailure(err).kind, kind)
})

test("the log line names the cause and never carries the key, a header or a client fact", async () => {
  const { reportOpenAIFailure } = await import("./openaiFailure")
  const out = await captured(() => {
    reportOpenAIFailure(noCredits(), "chat")
    reportOpenAIFailure(api(401, { message: `Incorrect API key provided: ${KEY}. You can find it` }), "chat")
    reportOpenAIFailure(api(401, { message: "Incorrect API key provided: sk-proj-***********9KEY. You can" }), "embedding")
    reportOpenAIFailure(api(401, { message: "Incorrect API key provided: oddkey-9KEY. You can" }), "embedding")
    reportOpenAIFailure(api(400, { message: "Invalid input: Petar Petrović duguje 5.000 EUR", code: "invalid_value" }), "chat")
    reportOpenAIFailure(new Error("Petar Petrović duguje"), "chat")
  })
  assert.match(out, /"kind":"quota".*"status":429.*"code":"credit_balance_exhausted".*no credits remaining/)
  assert.match(out, /"kind":"bad_request".*"code":"invalid_value"/)
  for (const secret of [KEY, "9KEY", "HEADERSECRET", "Petrović"]) assert.ok(!out.includes(secret), secret)
})

test("callAI logs in production and throws the kind, not OpenAI's text", async () => {
  const realFetch = globalThis.fetch
  const env = process.env as Record<string, string | undefined>
  const before = env.NODE_ENV
  env.NODE_ENV = "production"
  globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}`, code: "invalid_api_key" } }), { status: 401, headers: { "content-type": "application/json" } })) as typeof fetch
  try {
    // The client keeps the fetch it was built with, so load the module now.
    const { callAI, OpenAICallError } = await import("./openai")
    let thrown: unknown
    const out = await captured(async () => {
      thrown = await callAI({ systemPrompt: "s", userPrompt: "KLIJENT Petrović" }).catch((e) => e)
    })
    assert.ok(thrown instanceof OpenAICallError)
    assert.equal((thrown as InstanceType<typeof OpenAICallError>).kind, "auth")
    assert.match(out, /\[openai\] call failed .*"where":"chat","kind":"auth"/)
    assert.ok(!out.includes(KEY) && !out.includes("Petrović"))
  } finally {
    globalThis.fetch = realFetch
    env.NODE_ENV = before
  }
})

test("the page's text comes from the code, never from the server's text", async () => {
  const { AiRequestError, aiErrorText, searchNoticeKey } = await import("./aiErrorMessage")
  const t = (k: string) => k
  assert.equal(aiErrorText(new AiRequestError(503, { error: "AI service error", code: "ai_unavailable" }), t, "f"), "aiErrors.unavailable")
  assert.equal(aiErrorText(new AiRequestError(504, { code: "ai_timeout" }), t, "f"), "aiErrors.timeout")
  assert.equal(aiErrorText(new AiRequestError(500, { error: "Internal server error" }), t, "f"), "f")
  assert.equal(aiErrorText(new AiRequestError(500, { code: "toString" }), t, "f"), "f")
  assert.equal(aiErrorText(new TypeError("Failed to fetch"), t, "f"), "f")
  assert.equal(searchNoticeKey([{ reason: "timeout" }]), "research.errors.incomplete")
  assert.equal(searchNoticeKey([{ reason: "timeout" }, { reason: "failed" }]), "research.errors.partlyFailed")
  assert.equal(searchNoticeKey([{ reason: "timeout" }, { reason: "failed" }, { reason: "unavailable" }]), "research.errors.unavailable")
})

test("search tells a refused call, a timeout and a database error apart", async () => {
  const { vectorAbandonedReason } = await import("./legalRag")
  for (const kind of ["auth", "quota", "model_gone", "rate_limit", "provider"]) assert.equal(vectorAbandonedReason(`Embedding failed: ${kind}`), "unavailable")
  assert.equal(vectorAbandonedReason("Embedding failed: timeout"), "timeout")
  assert.equal(vectorAbandonedReason("RAG RPC timeout after 8000ms"), "timeout")
  assert.equal(vectorAbandonedReason("canceling statement due to statement timeout"), "timeout")
  assert.equal(vectorAbandonedReason("function match_legal_articles does not exist"), "failed")
  assert.equal(vectorAbandonedReason("Embedding failed: bad_request"), "failed")
})

const alert = { kind: "quota", errorClass: "RateLimitError", status: 429, code: "credit_balance_exhausted", message: "You have no credits remaining.", where: "chat" }

/** The claim as the SQL function does it: atomic, one per hour. */
function fakeAlerts(over: Partial<Record<"claim" | "send", () => Promise<never>>> = {}) {
  let now = Date.parse("2026-12-22T16:27:14Z")
  let claimed: number | null = null
  const sent: { subject: string; text: string; idempotencyKey: string }[] = []
  const log: string[] = []
  return {
    sent, log,
    advance: (minutes: number) => void (now += minutes * 60_000),
    deps: {
      now: () => new Date(now),
      claim: over.claim ?? (async () => {
        if (claimed !== null && now - claimed < 3_600_000) return null
        claimed = now
        return new Date(now).toISOString()
      }),
      release: async (at: string) => { if (claimed === Date.parse(at)) claimed = null },
      send: over.send ?? (async (m: { subject: string; text: string; idempotencyKey: string }) => void sent.push(m)),
      log: (line: string) => void log.push(line),
    },
  }
}

test("one email at the first failure, then at most one an hour", async () => {
  const { sendOpenAIAlert } = await import("./email/openaiAlert")
  const f = fakeAlerts()
  const burst = await Promise.all(Array.from({ length: 10 }, () => sendOpenAIAlert(alert, f.deps)))
  assert.equal(burst.filter((r) => r === "sent").length, 1)
  f.advance(59)
  assert.equal(await sendOpenAIAlert(alert, f.deps), "limited")
  f.advance(1)
  assert.equal(await sendOpenAIAlert({ ...alert, kind: "auth" }, f.deps), "sent")
  assert.equal(f.sent.length, 2)
  assert.match(f.sent[0]!.text, /balance or billing limit is exhausted[\s\S]*status 429, code credit_balance_exhausted/)
})

test("a broken limit does not silence the alert, and a failed send is retried", async () => {
  const { sendOpenAIAlert } = await import("./email/openaiAlert")
  const noDb = fakeAlerts({ claim: async () => { throw new Error("function does not exist") } })
  await sendOpenAIAlert(alert, noDb.deps)
  await sendOpenAIAlert(alert, noDb.deps)
  assert.equal(noDb.sent.length, 2)
  // Resend drops the repeat: same key.
  assert.equal(noDb.sent[0]!.idempotencyKey, noDb.sent[1]!.idempotencyKey)

  const noMail = fakeAlerts({ send: async () => { throw new Error("RESEND_API_KEY is not configured") } })
  assert.equal(await sendOpenAIAlert(alert, noMail.deps), "failed")
  assert.ok(noMail.log.includes("[alert] openai alert NOT sent"))
  assert.notEqual(await noMail.deps.claim(), null, "the claim was given back")
})
