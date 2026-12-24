/**
 * One email to support@legantis.app when OpenAI refuses the key, the balance is empty or the model
 * is gone; then at most one an hour while it lasts. Same Resend account, sender and recipient as the
 * quarterly sync's failure mail (.github/workflows/quarterly-sync.yml).
 *
 * The hour is held in the database (supabase/migrations/20261222180000_service_alerts.sql): server
 * instances share no memory, so a limit kept here would send one email per instance.
 */
import { after } from "next/server"

import { supabaseAdmin } from "../supabase/admin"
import { getResend } from "./resend"

export const ALERT_KEY = "openai"
export const ALERT_INTERVAL_SECONDS = 3600
const TO = "support@legantis.app"
const FROM = "Legantis <noreply@legantis.app>"

export type OpenAIAlert = {
  kind: string
  errorClass: string
  status: number | null
  code: string | null
  message: string | null
  where: string
}

export type OpenAIAlertDeps = {
  now(): Date
  /** The claim's timestamp, or null when another claim is less than an interval old. Throws if it cannot tell. */
  claim(): Promise<string | null>
  /** Give the claim back, so the next failure tries again. */
  release(claimedAt: string): Promise<void>
  send(mail: { subject: string; text: string; html: string; idempotencyKey: string }): Promise<void>
  log(line: string, detail: Record<string, unknown>): void
}

const REASON: Record<string, string> = {
  auth: "OpenAI rejected the API key",
  quota: "the OpenAI balance or billing limit is exhausted",
  model_gone: "OpenAI says the model does not exist or is not available to this key",
}

export function buildAlertMail(a: OpenAIAlert, at: Date): { subject: string; text: string; html: string } {
  const reason = REASON[a.kind] ?? "OpenAI calls are failing"
  const lines = [
    `Legantis cannot use OpenAI: ${reason}.`,
    "Predictions and contracts fail. Search returns keyword results only.",
    `Time: ${at.toISOString()}`,
    `Failed call: ${a.where}`,
    `Error: ${a.errorClass}, status ${a.status ?? "none"}, code ${a.code ?? "none"}`,
    ...(a.message ? [`OpenAI says: ${a.message}`] : []),
    "Billing: https://platform.openai.com/settings/organization/billing/",
    "While this lasts you get at most one of these emails an hour.",
  ]
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return {
    subject: `Legantis: OpenAI calls are FAILING (${a.kind})`,
    text: lines.join("\n"),
    html: lines.map((l) => `<p>${esc(l)}</p>`).join(""),
  }
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200)

/** Never throws. */
export async function sendOpenAIAlert(a: OpenAIAlert, deps: OpenAIAlertDeps): Promise<"sent" | "limited" | "failed"> {
  let claimedAt: string | null = null
  // If the limit cannot be read, send anyway: Resend drops a repeat of the same key within the hour.
  let idempotencyKey = `openai-alert/hour/${deps.now().toISOString().slice(0, 13)}`
  try {
    claimedAt = await deps.claim()
    if (claimedAt === null) return "limited"
    idempotencyKey = `openai-alert/${claimedAt}`
  } catch (err) {
    deps.log("[alert] hourly limit unavailable, sending anyway", { message: messageOf(err) })
  }
  try {
    await deps.send({ ...buildAlertMail(a, deps.now()), idempotencyKey })
    deps.log("[alert] openai alert sent", { kind: a.kind, where: a.where })
    return "sent"
  } catch (err) {
    deps.log("[alert] openai alert NOT sent", { kind: a.kind, message: messageOf(err) })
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

const liveDeps: OpenAIAlertDeps = {
  now: () => new Date(),
  async claim() {
    // The generated types predate both functions.
    const { data, error } = await supabaseAdmin.rpc("claim_service_alert" as never, {
      p_key: ALERT_KEY,
      p_interval_seconds: ALERT_INTERVAL_SECONDS,
    } as never)
    if (error) throw new Error(error.message)
    return (data as string | null) ?? null
  },
  async release(claimedAt) {
    const { error } = await supabaseAdmin.rpc("release_service_alert" as never, {
      p_key: ALERT_KEY,
      p_claimed_at: claimedAt,
    } as never)
    if (error) throw new Error(error.message)
  },
  async send({ subject, text, html, idempotencyKey }) {
    const { error } = await getResend().emails.send({ from: FROM, to: [TO], subject, text, html }, { idempotencyKey })
    if (error) throw new Error(error.message || "Resend rejected the email")
  },
  // eslint-disable-next-line no-console
  log: (line, detail) => console.error(line, JSON.stringify(detail)),
}

/** One search makes many failing calls at once; one claim a minute per instance is enough. */
const LOCAL_PAUSE_MS = 60_000
let lastTriedAt = 0

/** Sends after the response, so the user does not wait. Never throws. Emails from production only. */
export function scheduleOpenAIAlert(a: OpenAIAlert): void {
  const now = Date.now()
  if (now - lastTriedAt < LOCAL_PAUSE_MS) return
  lastTriedAt = now
  if (process.env.VERCEL_ENV !== "production") {
    liveDeps.log("[alert] not production, would email", { to: TO, subject: buildAlertMail(a, new Date(now)).subject })
    return
  }
  const run = async () => {
    await sendOpenAIAlert(a, liveDeps)
  }
  try {
    after(run)
  } catch {
    // Outside a request there is nothing to wait for.
    void run()
  }
}
