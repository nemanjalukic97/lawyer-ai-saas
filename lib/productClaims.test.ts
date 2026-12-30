/**
 * The app's own pages must not sell what the product does not do, and the numbers they give must be
 * the ones it enforces. Run: npx tsx --test lib/productClaims.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { PLAN_ENTITLEMENTS } from "../app/(app)/dashboard/lib/entitlements"
import { FEATURES, PRICING_TIERS } from "../types"
import { MESSAGES } from "./i18n/messages"
import { lookupMessage } from "./i18n/translate"
import type { LanguageCode } from "./i18n/types"

const LANGS = Object.keys(MESSAGES) as LanguageCode[]

function texts(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]]
  if (!value || typeof value !== "object") return []
  return Object.entries(value).flatMap(([k, v]) => texts(v, path ? `${path}.${k}` : k))
}

/** Build the feature, then take its line out. */
const NOT_BUILT: [string, RegExp][] = [
  ["client portal", /client[- ]portal|klijentsk\w+ portal|portal\w* za stranke|portal access|pristup portalu|dostop\w* do portala/i],
  ["priority support", /priority support|prioritetn\w+ podršk|prednostn\w+ podpor/i],
  ["several users", /team members|članova tima|iz tima|članov ekipe|v ekipi/i],
  ["a count of AI features", /\d+\+ AI/i],
  ["live suggestions", /real-time|u realnom vremenu|v realnem času/i],
]

test("no language file sells a feature that is not built", () => {
  for (const lang of LANGS) {
    for (const [path, text] of texts(MESSAGES[lang])) {
      for (const [claim, pattern] of NOT_BUILT) assert.doesNotMatch(text, pattern, `${lang} ${path}: ${claim}`)
    }
  }
})

test("the plan cards give the call limit the product enforces, in every language", () => {
  for (const tier of PRICING_TIERS) {
    const calls = tier.features.find((f) => f.includes("AI calls"))
    assert.equal(calls, `${PLAN_ENTITLEMENTS[tier.id].aiCallsPerDay} AI calls/day`)
  }
  for (const lang of LANGS) {
    const hint = lookupMessage(MESSAGES, lang, "billing.currentPlan.freeHint")
    assert.match(String(hint), new RegExp(`\\b${PLAN_ENTITLEMENTS.free.aiCallsPerDay} AI`), lang)
  }
})

test("every plan card line and feature card has its own text in every language", () => {
  for (const lang of LANGS) {
    const own = new Set(texts(MESSAGES[lang]).map(([path]) => path))
    for (const tier of PRICING_TIERS) {
      for (const f of tier.features) assert.ok(own.has(`home.pricing.tiers.${tier.id}.features.${f}`), `${lang} ${tier.id} ${f}`)
    }
    for (const f of FEATURES) assert.ok(own.has(`home.features.items.${f.id}.description`), `${lang} ${f.id}`)
  }
})

test("what the pricing text says about the plans is what they include", () => {
  for (const id of ["solo", "professional", "firm"] as const) {
    const has = PLAN_ENTITLEMENTS[id].features
    assert.ok(has.document_generation && has.contract_drafting && has.legal_research, id)
    for (const f of ["case_prediction", "document_analysis", "document_redlining"] as const) assert.equal(has[f], id !== "solo", `${id} ${f}`)
  }
})
