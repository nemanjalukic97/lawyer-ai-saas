/**
 * Which Paddle errors send an alert, how often, and what the daily check does.
 * No network. Run: npx tsx --test lib/paddleFailure.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { ApiError } from "@paddle/paddle-node-sdk"

process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9"
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "test"
delete process.env.VERCEL_ENV

const api = (code: string, type = "request_error") =>
  new ApiError({ type, code, detail: `detail of ${code}`, documentation_url: "" } as never, null)

test("a refused key or permission counts; a customer's own error does not", async () => {
  const { paddleRefusalCode } = await import("./paddleFailure")
  for (const code of ["authentication_malformed", "authentication_missing", "invalid_token", "forbidden"]) {
    assert.equal(paddleRefusalCode(api(code)), code)
    // The library's other build: same fields, another class.
    assert.equal(paddleRefusalCode(Object.assign(new Error("x"), { type: "request_error", code })), code)
  }
  for (const err of [api("not_found"), api("too_many_requests"), api("transaction_default_checkout_url_not_set"), api("internal_error", "api_error"), new Error("forbidden"), null]) {
    assert.equal(paddleRefusalCode(err), null)
  }
})

test("the daily check: healthy, refused, unknown refusal, Paddle down, too slow, no key", async () => {
  const { checkPaddleKey } = await import("./paddleFailure")
  const run = async (list: (() => Promise<unknown>) | null) => {
    const alerts: string[] = []
    const result = await checkPaddleKey(list ? { eventTypes: { list } } : null, (code, where) => void alerts.push(`${code}@${where}`), 20)
    return [result, ...alerts]
  }
  const fail = (err: Error) => async () => { throw err }
  assert.deepEqual(await run(async () => []), ["ok"])
  assert.deepEqual(await run(fail(api("authentication_malformed"))), ["refused", "authentication_malformed@daily check"])
  // Paddle does not document the answer for an expired key.
  assert.deepEqual(await run(fail(api("some_new_expiry_code"))), ["refused", "some_new_expiry_code@daily check"])
  assert.deepEqual(await run(fail(api("too_many_requests"))), ["unknown"])
  assert.deepEqual(await run(fail(api("internal_error", "api_error"))), ["unknown"])
  assert.deepEqual(await run(fail(new TypeError("fetch failed"))), ["unknown"])
  assert.deepEqual(await run(() => new Promise(() => {})), ["unknown"])
  assert.deepEqual(await run(null), ["not_configured", "not_configured@daily check"])
})

test("one Paddle mail an hour, under its own key, with what to do", async () => {
  const { buildPaddleAlertMail } = await import("./paddleFailure")
  const { sendServiceAlert } = await import("./email/serviceAlert")
  let now = Date.parse("2026-12-30T09:00:00Z")
  let claimed: number | null = null
  const sent: { subject: string; text: string; idempotencyKey: string }[] = []
  const deps = {
    now: () => new Date(now),
    claim: async () => {
      if (claimed !== null && now - claimed < 3_600_000) return null
      claimed = now
      return new Date(now).toISOString()
    },
    release: async () => void (claimed = null),
    send: async (m: { subject: string; text: string; idempotencyKey: string }) => void sent.push(m),
    log: () => {},
  }
  const a = { code: "authentication_malformed", where: "checkout" }
  const alert = { key: "paddle" as const, mail: (at: Date) => buildPaddleAlertMail(a, at), detail: a }
  assert.equal(await sendServiceAlert(alert, deps), "sent")
  now += 59 * 60_000
  assert.equal(await sendServiceAlert(alert, deps), "limited")
  now += 60_000
  assert.equal(await sendServiceAlert(alert, deps), "sent")
  assert.equal(sent.length, 2)
  assert.match(sent[0]!.idempotencyKey, /^paddle-alert\//)
  assert.match(sent[0]!.text, /Failed call: checkout[\s\S]*authentication_malformed[\s\S]*redeploy/)
})

test("an OpenAI alert does not hold back a Paddle one", async () => {
  const { scheduleOpenAIAlert } = await import("./email/openaiAlert")
  const { alertPaddle, reportPaddleFailure } = await import("./paddleFailure")
  const original = console.error
  const lines: string[] = []
  console.error = (...x: unknown[]) => void lines.push(x.join(" "))
  try {
    scheduleOpenAIAlert({ kind: "quota", errorClass: "E", status: 429, code: null, message: null, where: "chat" })
    reportPaddleFailure(api("not_found"), "confirm")
    reportPaddleFailure(api("forbidden"), "confirm")
    alertPaddle("not_configured", "checkout")
  } finally {
    console.error = original
  }
  assert.equal(lines.length, 2)
  assert.match(lines[0]!, /not production, would email.*OpenAI/)
  assert.match(lines[1]!, /not production, would email.*Paddle calls are FAILING \(forbidden\)/)
})
