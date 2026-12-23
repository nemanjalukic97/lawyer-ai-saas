import test from "node:test"
import assert from "node:assert/strict"
import { buildPredictionSystemPrompt, PREDICTION_LABEL_RULE, sectionConfigForLanguage } from "./predictionPrompts"

const prompt = buildPredictionSystemPrompt("serbia", "Serbian", sectionConfigForLanguage("sr"))

test("the prompt keeps its own labels out of the answer", () => {
  assert.ok(prompt.includes(PREDICTION_LABEL_RULE))
})

test("the off-point source is named by law and known number, not by rank, and no number is guessed", () => {
  assert.ok(!/state in one sentence that RANK/.test(prompt))
  assert.ok(prompt.includes("this source, named by its law and its article number if it has one, and not by its rank, does not apply"))
  assert.ok(PREDICTION_LABEL_RULE.includes("never state or guess a number"))
})
