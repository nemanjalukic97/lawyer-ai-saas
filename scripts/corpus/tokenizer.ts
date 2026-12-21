/**
 * The tokenizer text-embedding-3-small counts with (cl100k_base). The article
 * cutter uses it to split an article whose embedding input would exceed its
 * token budget; the ingest's embed() uses it to cut an input to the model's limit.
 */
import { getEncoding } from "js-tiktoken"

export const tokenEncoder = getEncoding("cl100k_base")

export function countTokens(text: string): number {
  return tokenEncoder.encode(text, [], "all").length
}

/** The text cut to at most maxTokens tokens. Unchanged when it already fits. */
export function truncateToTokens(text: string, maxTokens: number): string {
  const tokens = tokenEncoder.encode(text, [], "all")
  if (tokens.length <= maxTokens) return text
  return tokenEncoder.decode(tokens.slice(0, maxTokens))
}
