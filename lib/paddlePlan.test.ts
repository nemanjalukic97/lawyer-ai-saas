import assert from "node:assert/strict"
import test from "node:test"

import { planFromItems } from "./paddlePlan"

const prices = { solo: "pri_solo", professional: "pri_pro", firm: "pri_firm" }
const item = (id: string, extra = {}) => ({ price: { id }, quantity: 1, ...extra })

test("the paid price names the plan", () => {
  assert.equal(planFromItems([item("pri_solo")], prices), "solo")
  assert.equal(planFromItems([item("pri_pro")], prices), "professional")
  assert.equal(planFromItems([item("pri_firm")], prices), "firm")
})

test("an unknown, missing or ambiguous price names no plan", () => {
  assert.equal(planFromItems([item("pri_other")], prices), null)
  assert.equal(planFromItems([], prices), null)
  assert.equal(planFromItems(undefined, prices), null)
  assert.equal(planFromItems([{ price: null }], prices), null)
  assert.equal(planFromItems([item("pri_solo"), item("pri_firm")], prices), null)
})

test("a removed subscription item does not count", () => {
  assert.equal(
    planFromItems([item("pri_firm", { status: "inactive" }), item("pri_solo", { status: "active" })], prices),
    "solo"
  )
})

test("a price that is not configured never matches", () => {
  const missing = { solo: undefined, professional: "", firm: "pri_firm" }
  assert.equal(planFromItems([item("")], missing), null)
  assert.equal(planFromItems([{ price: {} }], missing), null)
})
