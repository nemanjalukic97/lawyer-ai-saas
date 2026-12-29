import assert from "node:assert/strict"
import test from "node:test"

import { signupOutcome } from "./signupOutcome"

const fail = (message: string, code?: string, status = 400) =>
  signupOutcome({ user: null, session: null, error: { message, code, status } })

test("a new and an already registered address give the page the same answer", () => {
  const fresh = signupOutcome({ user: { identities: [{}] }, session: null, error: null })
  const known = signupOutcome({ user: { identities: [] }, session: null, error: null })
  assert.deepEqual(fresh, { status: "check_mail", repeated: false })
  assert.deepEqual(known, { status: "check_mail", repeated: true })
})

test("errors that depend on the address give that answer too", () => {
  assert.equal(fail("User already registered", "user_already_exists", 422).status, "check_mail")
  assert.equal(
    fail(
      "For security purposes, you can only request this after 42 seconds.",
      "over_email_send_rate_limit",
      429
    ).status,
    "check_mail"
  )
})

test("other errors keep their own message", () => {
  const code = (o: ReturnType<typeof signupOutcome>) => (o.status === "error" ? o.code : o.status)
  assert.equal(code(fail("Password should be at least 6 characters.", "weak_password", 422)), "weak_password")
  assert.equal(code(fail("email rate limit exceeded", "over_email_send_rate_limit", 429)), "busy")
  assert.equal(code(fail("Unable to validate email address: invalid format", "validation_failed")), "invalid_email")
  assert.equal(code(fail("Database error saving new user", "unexpected_failure", 500)), "failed")
})
