/**
 * What the page says when an AI request fails: the route sends a code, the page translates it.
 * The route's `error` text is English and never shown. Used by the browser, so no server imports.
 */
export const AI_ERROR_KEYS = {
  ai_unavailable: "aiErrors.unavailable",
  ai_timeout: "aiErrors.timeout",
  ai_failed: "aiErrors.failed",
  plan_required: "aiErrors.planRequired",
  daily_limit: "aiErrors.dailyLimit",
  sign_in: "aiErrors.signIn",
} as const

export type AiErrorCode = keyof typeof AI_ERROR_KEYS

export function readAiErrorCode(data: unknown): AiErrorCode | null {
  const code = data && typeof data === "object" ? (data as { code?: unknown }).code : null
  return typeof code === "string" && Object.hasOwn(AI_ERROR_KEYS, code) ? (code as AiErrorCode) : null
}

/** A failed AI request. `message` is for logs; show aiErrorText. */
export class AiRequestError extends Error {
  readonly code: AiErrorCode | null
  constructor(status: number, data: unknown) {
    super(`AI request failed (status ${status})`)
    this.name = "AiRequestError"
    this.code = readAiErrorCode(data)
  }
}

export async function aiRequestError(response: Response): Promise<AiRequestError> {
  return new AiRequestError(response.status, await response.json().catch(() => null))
}

export function aiErrorText(err: unknown, t: (key: string) => string, fallbackKey: string): string {
  return t(err instanceof AiRequestError && err.code ? AI_ERROR_KEYS[err.code] : fallbackKey)
}

/** Why part of a search is missing. Most serious first. */
export type AbandonedReason = "unavailable" | "failed" | "timeout"

/** The notice above partial search results. An entry without a reason counts as a timeout. */
export function searchNoticeKey(abandoned: Array<{ reason?: string }> | undefined): string {
  const has = (reason: AbandonedReason) => (abandoned ?? []).some((a) => a.reason === reason)
  if (has("unavailable")) return "research.errors.unavailable"
  if (has("failed")) return "research.errors.partlyFailed"
  return "research.errors.incomplete"
}
