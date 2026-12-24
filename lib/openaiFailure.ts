/**
 * Every failed OpenAI call goes through reportOpenAIFailure: one log line, in production too,
 * and for a failure that will not heal by itself an email (lib/email/openaiAlert.ts).
 *
 * Only named fields are ever logged. Never log the error object: an SDK error carries the
 * response headers, and a request error can quote the request, which holds client facts.
 */
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from "openai"

import { scheduleOpenAIAlert } from "./email/openaiAlert"

export type OpenAIFailureKind =
  /** Bad, revoked or missing key. */
  | "auth"
  /** No credits, or a billing limit reached. */
  | "quota"
  /** The model does not exist any more, or this key may not use it. */
  | "model_gone"
  /** Too many requests for now. Not a billing failure. */
  | "rate_limit"
  /** Too slow, or cut off by the caller's own deadline. */
  | "timeout"
  /** OpenAI's side or the network. */
  | "provider"
  | "bad_request"
  | "other"

export type OpenAIFailure = {
  kind: OpenAIFailureKind
  errorClass: string
  status: number | null
  code: string | null
  message: string | null
}

const QUOTA_CODE = /insufficient_quota|credit_balance|billing/i
const MAX_MESSAGE = 300

/** Class names by reference: the server bundle is minified, so constructor.name is not reliable. */
const CLASS_NAMES = [
  [APIConnectionTimeoutError, "APIConnectionTimeoutError"],
  [APIConnectionError, "APIConnectionError"],
  [APIUserAbortError, "APIUserAbortError"],
  [AuthenticationError, "AuthenticationError"],
  [PermissionDeniedError, "PermissionDeniedError"],
  [NotFoundError, "NotFoundError"],
  [RateLimitError, "RateLimitError"],
  [BadRequestError, "BadRequestError"],
  [InternalServerError, "InternalServerError"],
  [APIError, "APIError"],
] as const

function errorClassOf(err: unknown): string {
  for (const [cls, name] of CLASS_NAMES) if (err instanceof cls) return name
  return err instanceof Error ? err.name : typeof err
}

/** OpenAI's 401 text repeats part of the key. */
export function maskSecrets(text: string): string {
  let out = text
  const key = process.env.OPENAI_API_KEY
  if (key && key.length >= 8) out = out.split(key).join("[key]")
  return out
    .replace(/(api key provided:?\s*)\S+/gi, "$1[key]")
    .replace(/\bsk-[A-Za-z0-9_*.-]+/g, "[key]")
    .replace(/\bbearer\s+\S+/gi, "Bearer [key]")
}

function kindOf(err: unknown): OpenAIFailureKind {
  if (err instanceof Error && err.name === "OpenAIConfigError") return "auth"
  if (err instanceof APIUserAbortError || err instanceof APIConnectionTimeoutError) return "timeout"
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) return "timeout"
  if (err instanceof APIConnectionError) return "provider"
  if (!(err instanceof APIError)) return "other"
  const status = err.status as number | undefined
  if (QUOTA_CODE.test(`${err.code ?? ""} ${err.type ?? ""}`)) return "quota"
  if (status === 401 || status === 403) return "auth"
  if (status === 402) return "quota"
  if (status === 404) return "model_gone"
  if (status === 408) return "timeout"
  if (status === 429) return "rate_limit"
  if (status != null && status >= 500) return "provider"
  return status != null && status >= 400 ? "bad_request" : "other"
}

export function classifyOpenAIFailure(err: unknown): OpenAIFailure {
  const kind = kindOf(err)
  const api = err instanceof APIError ? err : null
  // A request error can quote the input, and any other error is not OpenAI's text at all.
  const safe = kind !== "bad_request" && kind !== "other"
  return {
    kind,
    errorClass: errorClassOf(err),
    status: (api?.status as number | undefined) ?? null,
    code: api?.code ?? null,
    message: safe && err instanceof Error ? maskSecrets(err.message).slice(0, MAX_MESSAGE) : null,
  }
}

/** `where` names the feature or call site, never anything the user typed. */
export function reportOpenAIFailure(err: unknown, where: string): OpenAIFailure {
  const failure = classifyOpenAIFailure(err)
  // eslint-disable-next-line no-console
  console.error("[openai] call failed", JSON.stringify({ where, ...failure }))
  if (failure.kind === "auth" || failure.kind === "quota" || failure.kind === "model_gone") {
    scheduleOpenAIAlert({ ...failure, where })
  }
  return failure
}
