/**
 * The prompt and the limitation guard must ask for the same thing. "In words only" (meant for probability)
 * told the model to leave out the start date that the guard then rejected the answer for not naming.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { buildPredictionSystemPrompt, sectionConfigForLanguage } from "./predictionPrompts"

const prompt = buildPredictionSystemPrompt("serbia", "Serbian", sectionConfigForLanguage("sr"))

test("the outcome is asked to name the start date in digits, and still no probability", () => {
  assert.ok(!prompt.includes("in words only"))
  assert.ok(prompt.includes("write dates, periods and elapsed time in digits"))
  assert.ok(prompt.includes("state in this section the date the period runs from"))
  assert.ok(prompt.includes("Do NOT state a numeric probability of success"))
})
