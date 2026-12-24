import OpenAI from "openai"

import { reportOpenAIFailure, type OpenAIFailureKind } from "./openaiFailure"

/** The chat model behind callAI. Its reasoning tokens count toward maxTokens. */
export const CHAT_MODEL = "gpt-6.2-sol"
/** This model rejects "none"; its default is "medium". */
const REASONING_EFFORT = "low"
/** $ per 1M tokens (OpenAI model page, 2026-12-22; prompts under 272K tokens). */
const PRICE = { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 }

export interface CallAIParams {
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  /** Ask the model for a single JSON object (OpenAI json_object response format). */
  jsonMode?: boolean
  /** Aborts the request (e.g. at a route's deadline); the call then throws OpenAICallError. */
  signal?: AbortSignal
}

export interface CallAIResult {
  content: string
  tokensUsed: number
  costUsd: number
}

export class OpenAIConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "OpenAIConfigError"
  }
}

export class OpenAICallError extends Error {
  readonly kind: OpenAIFailureKind
  constructor(message: string, kind: OpenAIFailureKind) {
    super(message)
    this.name = "OpenAICallError"
    this.kind = kind
  }
}

const apiKey = process.env.OPENAI_API_KEY

const openai = apiKey ? new OpenAI({ apiKey }) : null

export async function callAI({
  systemPrompt,
  userPrompt,
  maxTokens = 4000,
  jsonMode = false,
  signal,
}: CallAIParams): Promise<CallAIResult> {
  if (!apiKey || !openai) {
    const err = new OpenAIConfigError("OPENAI_API_KEY is not set")
    reportOpenAIFailure(err, "chat")
    throw err
  }

  const safeMaxTokens = maxTokens > 0 ? maxTokens : 4000

  try {
    const response = await openai.chat.completions.create({
      // This model answers 400 to max_tokens and to any temperature other than 1.
      model: CHAT_MODEL,
      reasoning_effort: REASONING_EFFORT,
      max_completion_tokens: safeMaxTokens,
      ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }, signal ? { signal } : undefined)

    const choice = response.choices[0]
    const rawContent = choice?.message?.content
    const content =
      typeof rawContent === "string"
        ? rawContent
        : rawContent == null
        ? ""
        : JSON.stringify(rawContent)

    const promptTokens = response.usage?.prompt_tokens ?? 0
    const completionTokens = response.usage?.completion_tokens ?? 0
    const tokensUsed = promptTokens + completionTokens

    // cache_write_tokens is not in the SDK's types yet.
    const details = response.usage?.prompt_tokens_details as { cached_tokens?: number; cache_write_tokens?: number } | undefined
    const cached = details?.cached_tokens ?? 0
    const cacheWrite = details?.cache_write_tokens ?? 0
    const inputCost = (promptTokens - cached - cacheWrite) * PRICE.input + cached * PRICE.cachedInput + cacheWrite * PRICE.cacheWrite
    const costUsd = Number(((inputCost + completionTokens * PRICE.output) / 1_000_000).toFixed(6))

    return {
      content,
      tokensUsed,
      costUsd,
    }
  } catch (err) {
    const { kind } = reportOpenAIFailure(err, "chat")
    throw new OpenAICallError(`OpenAI call failed: ${kind}`, kind)
  }
}

