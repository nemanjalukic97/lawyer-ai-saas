/**
 * Client call for typed contract generation through /api/ai's contract mode.
 */

import type { RagMetadata } from "@/types/rag"

import { AiRequestError } from "./aiErrorMessage"
import type { ContractDocument } from "./contractDocument"
import type { PreparedContractRequest } from "./contractGeneration"
import type { ContractChecklistResult } from "./employmentChecklist"

export class ContractValidationError extends Error {
  readonly details: string[]
  constructor(details: string[]) {
    super("contract_validation_failed")
    this.name = "ContractValidationError"
    this.details = details
  }
}

export async function requestContractDocument(opts: {
  prepared: PreparedContractRequest
  featureType: "contract_generation" | "document_generation"
  jurisdiction: string
  category: string
  outputLanguage: string
  retrievalQuery?: string | null
  /** The wizard's contract type: the route anchors retrieval on it (lib/contractAnchor.ts). */
  documentKey?: string | null
}): Promise<{ document: ContractDocument; rag: RagMetadata | null; checklist: ContractChecklistResult | null }> {
  const { prepared } = opts
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemPrompt: prepared.systemPrompt,
      userPrompt: prepared.userPrompt,
      ...(opts.retrievalQuery ? { retrievalQuery: opts.retrievalQuery } : {}),
      featureType: opts.featureType,
      jurisdiction: opts.jurisdiction,
      category: opts.category,
      outputLanguage: opts.outputLanguage,
      responseFormat: "contract_document",
      contract: {
        ...(opts.documentKey ? { documentKey: opts.documentKey } : {}),
        requiredAmountKeys: prepared.validation.requiredAmountKeys,
        requiredDateKeys: prepared.validation.requiredDateKeys ?? [],
        optionalDateKeys: prepared.validation.optionalDateKeys ?? [],
        forbidNet: prepared.validation.forbidNet === true,
        ...(prepared.validation.allowEmployerActs ? { allowEmployerActs: true } : {}),
        ...(prepared.givenValues?.length ? { givenValues: prepared.givenValues } : {}),
        reflex: prepared.validation.reflex ?? null,
        reflexAllow: prepared.validation.reflexAllow ?? [],
        variety: prepared.validation.variety ?? null,
        euroName: prepared.validation.euroName ?? null,
        fixed: prepared.fixed,
      },
    }),
  })

  let data: {
    error?: string
    details?: string[]
    document?: ContractDocument
    rag?: RagMetadata
    checklist?: ContractChecklistResult
  } = {}
  try {
    data = await response.json()
  } catch {
    // fall through to the status-based message
  }

  if (response.status === 422 && data.error === "contract_validation_failed") {
    throw new ContractValidationError(Array.isArray(data.details) ? data.details : [])
  }
  if (!response.ok) {
    throw new AiRequestError(response.status, data)
  }
  if (!data.document) {
    throw new ContractValidationError(["the server returned no document"])
  }
  return { document: data.document, rag: data.rag ?? null, checklist: data.checklist ?? null }
}
