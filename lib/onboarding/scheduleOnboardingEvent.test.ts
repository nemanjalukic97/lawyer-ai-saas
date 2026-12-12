/**
 * Run: npx tsx --test lib/onboarding/scheduleOnboardingEvent.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { scheduleOnboardingEvent, type ScheduleAfterResponse } from "./scheduleOnboardingEvent"

type Task = () => Promise<void>

function fakeSupabase(insert: (row: unknown) => unknown) {
  return { from: () => ({ insert }) } as any
}

function capture(): { schedule: ScheduleAfterResponse; tasks: Task[] } {
  const tasks: Task[] = []
  return { schedule: (task) => void tasks.push(task), tasks }
}

const input = { event: "login_success", path: "/login" } as const

test("a rejected insert does not throw out of the scheduled task", async () => {
  const { schedule, tasks } = capture()
  scheduleOnboardingEvent(schedule, fakeSupabase(() => Promise.reject(new Error("db down"))), input, "u1")
  assert.equal(tasks.length, 1)
  await assert.doesNotReject(tasks[0]())
})

test("an insert that throws synchronously does not throw", async () => {
  const { schedule, tasks } = capture()
  scheduleOnboardingEvent(schedule, fakeSupabase(() => { throw new Error("boom") }), input, "u1")
  await assert.doesNotReject(tasks[0]())
})

test("a scheduler that throws does not reach the caller", () => {
  const broken: ScheduleAfterResponse = () => { throw new Error("after() unavailable") }
  assert.doesNotThrow(() =>
    scheduleOnboardingEvent(broken, fakeSupabase(() => Promise.resolve({ error: null })), input, "u1"),
  )
})

test("the caller is not held until the insert settles", () => {
  const { schedule, tasks } = capture()
  let inserted = false
  const result = scheduleOnboardingEvent(
    schedule,
    fakeSupabase(() => new Promise((resolve) => setTimeout(() => { inserted = true; resolve({ error: null }) }, 50))),
    input,
    "u1",
  )
  assert.equal(result, undefined)
  assert.equal(inserted, false)
  assert.equal(tasks.length, 1)
})

test("the scheduled task writes the event with the given user id", async () => {
  const { schedule, tasks } = capture()
  let row: unknown = null
  scheduleOnboardingEvent(schedule, fakeSupabase((r: unknown) => { row = r; return Promise.resolve({ error: null }) }), input, "u1")
  await tasks[0]()
  assert.deepEqual(row, { user_id: "u1", event: "login_success", path: "/login", metadata: null })
})
