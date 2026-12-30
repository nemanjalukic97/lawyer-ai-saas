/** The alert mail for OpenAI refusing the key, an empty balance or a model that is gone. See serviceAlert.ts. */
import {
  mailFromLines,
  scheduleServiceAlert,
  sendServiceAlert,
  type AlertMail,
  type ServiceAlert,
  type ServiceAlertDeps,
} from "./serviceAlert"

export type OpenAIAlert = {
  kind: string
  errorClass: string
  status: number | null
  code: string | null
  message: string | null
  where: string
}

const REASON: Record<string, string> = {
  auth: "OpenAI rejected the API key",
  quota: "the OpenAI balance or billing limit is exhausted",
  model_gone: "OpenAI says the model does not exist or is not available to this key",
}

export function buildAlertMail(a: OpenAIAlert, at: Date): AlertMail {
  const reason = REASON[a.kind] ?? "OpenAI calls are failing"
  return mailFromLines(`Legantis: OpenAI calls are FAILING (${a.kind})`, [
    `Legantis cannot use OpenAI: ${reason}.`,
    "Predictions and contracts fail. Search returns keyword results only.",
    `Time: ${at.toISOString()}`,
    `Failed call: ${a.where}`,
    `Error: ${a.errorClass}, status ${a.status ?? "none"}, code ${a.code ?? "none"}`,
    ...(a.message ? [`OpenAI says: ${a.message}`] : []),
    "Billing: https://platform.openai.com/settings/organization/billing/",
    "While this lasts you get at most one of these emails an hour.",
  ])
}

const toServiceAlert = (a: OpenAIAlert): ServiceAlert => ({
  key: "openai",
  mail: (at) => buildAlertMail(a, at),
  detail: { kind: a.kind, where: a.where },
})

/** Never throws. */
export const sendOpenAIAlert = (a: OpenAIAlert, deps: ServiceAlertDeps) => sendServiceAlert(toServiceAlert(a), deps)

/** Sends after the response. Never throws. Emails from production only. */
export const scheduleOpenAIAlert = (a: OpenAIAlert) => scheduleServiceAlert(toServiceAlert(a))
