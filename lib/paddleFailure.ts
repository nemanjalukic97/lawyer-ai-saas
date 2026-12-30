/**
 * Emails support when Paddle refuses our key, so a dead key cannot stop payments unnoticed.
 * Used by the checkout and confirm routes, and once a day by the trial job, because without
 * customers clicking no call would ever fail.
 */
import { mailFromLines, scheduleServiceAlert, type AlertMail } from "./email/serviceAlert"

export type PaddleAlert = { code: string; where: string }

/** The key itself is refused, or may not do this. https://developer.paddle.com/errors/overview */
const REFUSED = /^(authentication_\w+|invalid_token|invalid_access_token|forbidden|paddle_billing_not_enabled)$/

/**
 * Paddle's code when it turned a request down, else null. Read from the fields, not the class: the
 * library ships in two builds, and an error from one is not an instance of the other's ApiError.
 */
function requestErrorCode(err: unknown): string | null {
  if (!(err instanceof Error)) return null
  const { type, code } = err as Error & { type?: unknown; code?: unknown }
  return type === "request_error" && typeof code === "string" ? code : null
}

/** Paddle's code when it refused our key, else null. */
export function paddleRefusalCode(err: unknown): string | null {
  const code = requestErrorCode(err)
  return code !== null && REFUSED.test(code) ? code : null
}

export function buildPaddleAlertMail(a: PaddleAlert, at: Date): AlertMail {
  return mailFromLines(`Legantis: Paddle calls are FAILING (${a.code})`, [
    a.code === "not_configured"
      ? "Legantis cannot use Paddle: PADDLE_API_KEY is missing, or the environment (sandbox or production) is not set."
      : "Legantis cannot use Paddle: Paddle refused the API key or its permissions.",
    "Customers may be unable to buy a plan, and a payment may not be confirmed.",
    `Time: ${at.toISOString()}`,
    `Failed call: ${a.where}`,
    `Paddle's code: ${a.code}`,
    "Check in Paddle that the key has not expired or been revoked, and that it was copied whole into PADDLE_API_KEY in Vercel. Paddle says \"incorrectly formatted\" for a key that was cut short too.",
    "After changing the key in Vercel, redeploy: a running deployment keeps the old one.",
    "While this lasts you get at most one of these emails an hour.",
  ])
}

export function alertPaddle(code: string, where: string): void {
  const a = { code, where }
  scheduleServiceAlert({ key: "paddle", mail: (at) => buildPaddleAlertMail(a, at), detail: a })
}

/** For a route's catch. Other errors, such as an unknown transaction, are not about the key. */
export function reportPaddleFailure(err: unknown, where: string): void {
  const code = paddleRefusalCode(err)
  if (code) alertPaddle(code, where)
}

export type PaddleKeyCheck = "ok" | "refused" | "not_configured" | "unknown"

const CHECK_TIMEOUT_MS = 10_000

/**
 * One harmless read with the live key. Never throws. The request never changes, so any refusal of it
 * is about the key: Paddle does not document what it answers for an expired one.
 */
export async function checkPaddleKey(
  client: { eventTypes: { list(): Promise<unknown> } } | null,
  alert: (code: string, where: string) => void = alertPaddle,
  timeoutMs = CHECK_TIMEOUT_MS
): Promise<PaddleKeyCheck> {
  const where = "daily check"
  if (!client) {
    alert("not_configured", where)
    return "not_configured"
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      client.eventTypes.list(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs)
      }),
    ])
    return "ok"
  } catch (err) {
    const code = requestErrorCode(err)
    if (code !== null && code !== "too_many_requests") {
      alert(code, where)
      return "refused"
    }
    // Paddle down or slow: not our key, and tomorrow's check asks again.
    console.error("[paddle] daily check got no answer", JSON.stringify({ code, message: err instanceof Error ? err.message.slice(0, 200) : null }))
    return "unknown"
  } finally {
    clearTimeout(timer)
  }
}
