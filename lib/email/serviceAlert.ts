/**
 * One email to support@legantis.app when an outside service refuses us; then at most one an hour per
 * service while it lasts. Same Resend account, sender and recipient as the quarterly sync's failure
 * mail (.github/workflows/quarterly-sync.yml).
 *
 * The hour is held in the database (supabase/migrations/20261222180000_service_alerts.sql): server
 * instances share no memory, so a limit kept here would send one email per instance.
 */
import { after } from "next/server"

import { supabaseAdmin } from "../supabase/admin"
import { getResend } from "./resend"

export const ALERT_INTERVAL_SECONDS = 3600
const TO = "support@legantis.app"
const FROM = "Legantis <noreply@legantis.app>"

export type AlertMail = { subject: string; text: string; html: string }

export type ServiceAlert = {
  /** The service's row in service_alerts: each service has its own hour. */
  key: "openai" | "paddle"
  mail: (at: Date) => AlertMail
  /** Safe fields for the log line. */
  detail: Record<string, unknown>
}

export type ServiceAlertDeps = {
  now(): Date
  /** The claim's timestamp, or null when another claim is less than an interval old. Throws if it cannot tell. */
  claim(): Promise<string | null>
  /** Give the claim back, so the next failure tries again. */
  release(claimedAt: string): Promise<void>
  send(mail: AlertMail & { idempotencyKey: string }): Promise<void>
  log(line: string, detail: Record<string, unknown>): void
}

export function mailFromLines(subject: string, lines: string[]): AlertMail {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return { subject, text: lines.join("\n"), html: lines.map((l) => `<p>${esc(l)}</p>`).join("") }
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200)

/** Never throws. */
export async function sendServiceAlert(a: ServiceAlert, deps: ServiceAlertDeps): Promise<"sent" | "limited" | "failed"> {
  let claimedAt: string | null = null
  // If the limit cannot be read, send anyway: Resend drops a repeat of the same key within the hour.
  let idempotencyKey = `${a.key}-alert/hour/${deps.now().toISOString().slice(0, 13)}`
  try {
    claimedAt = await deps.claim()
    if (claimedAt === null) return "limited"
    idempotencyKey = `${a.key}-alert/${claimedAt}`
  } catch (err) {
    deps.log("[alert] hourly limit unavailable, sending anyway", { message: messageOf(err) })
  }
  try {
    await deps.send({ ...a.mail(deps.now()), idempotencyKey })
    deps.log(`[alert] ${a.key} alert sent`, a.detail)
    return "sent"
  } catch (err) {
    deps.log(`[alert] ${a.key} alert NOT sent`, { ...a.detail, message: messageOf(err) })
    if (claimedAt !== null) {
      try {
        await deps.release(claimedAt)
      } catch (releaseErr) {
        deps.log("[alert] claim not released", { message: messageOf(releaseErr) })
      }
    }
    return "failed"
  }
}

const liveDeps = (key: string): ServiceAlertDeps => ({
  now: () => new Date(),
  async claim() {
    // The generated types predate both functions.
    const { data, error } = await supabaseAdmin.rpc("claim_service_alert" as never, {
      p_key: key,
      p_interval_seconds: ALERT_INTERVAL_SECONDS,
    } as never)
    if (error) throw new Error(error.message)
    return (data as string | null) ?? null
  },
  async release(claimedAt) {
    const { error } = await supabaseAdmin.rpc("release_service_alert" as never, {
      p_key: key,
      p_claimed_at: claimedAt,
    } as never)
    if (error) throw new Error(error.message)
  },
  async send({ subject, text, html, idempotencyKey }) {
    const { error } = await getResend().emails.send({ from: FROM, to: [TO], subject, text, html }, { idempotencyKey })
    if (error) throw new Error(error.message || "Resend rejected the email")
  },
  log: (line, detail) => console.error(line, JSON.stringify(detail)),
})

/** One search makes many failing calls at once; one claim a minute per service and instance is enough. */
const LOCAL_PAUSE_MS = 60_000
const lastTriedAt = new Map<string, number>()

/** Sends after the response, so the user does not wait. Never throws. Emails from production only. */
export function scheduleServiceAlert(a: ServiceAlert): void {
  const now = Date.now()
  if (now - (lastTriedAt.get(a.key) ?? 0) < LOCAL_PAUSE_MS) return
  lastTriedAt.set(a.key, now)
  const deps = liveDeps(a.key)
  if (process.env.VERCEL_ENV !== "production") {
    deps.log("[alert] not production, would email", { to: TO, subject: a.mail(new Date(now)).subject })
    return
  }
  const run = async () => {
    await sendServiceAlert(a, deps)
  }
  try {
    after(run)
  } catch {
    // Outside a request there is nothing to wait for.
    void run()
  }
}
