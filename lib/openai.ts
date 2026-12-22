import OpenAI from "openai"

import { reportOpenAIFailure, type OpenAIFailureKind } from "./openaiFailure"

export interface CallAIParams {
  systemPrompt: string
  userPrompt: string
  maxTokens?: number
  /** Ask the model for a single JSON object (OpenAI json_object response format). */
  jsonMode?: boolean
  /** Sampling temperature; 0.3 when omitted. */
  temperature?: number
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
  temperature = 0.3,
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
      model: "gpt-4o",
      temperature,
      max_tokens: safeMaxTokens,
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

    // gpt-4o pricing
    const inputCost = (promptTokens * 0.005) / 1000
    const outputCost = (completionTokens * 0.015) / 1000
    const costUsd = Number((inputCost + outputCost).toFixed(6))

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

