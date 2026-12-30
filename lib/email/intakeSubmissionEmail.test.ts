/** Run: npx tsx --test lib/email/intakeSubmissionEmail.test.ts */
import assert from "node:assert/strict"
import test from "node:test"

import { buildIntakeSubmissionEmail, intakeEmailLanguage } from "./intakeSubmissionEmail"

test("the stored `en` is not a choice: the jurisdiction decides", () => {
  assert.equal(intakeEmailLanguage("en", "croatia"), "hr")
  assert.equal(intakeEmailLanguage(null, "slovenia"), "sl")
  assert.equal(intakeEmailLanguage("English", "serbia"), "en")
  assert.equal(intakeEmailLanguage("Bosnian", "serbia"), "bs")
  assert.equal(intakeEmailLanguage(null, null), "sr")
})

test("each language names the form, links to its answers and leaves no placeholder", () => {
  for (const language of ["en", "sr", "bs", "hr", "sl", "me"] as const) {
    const m = buildIntakeSubmissionEmail({ language, formId: "f-1", formTitle: "Prijem <b>\n$& novi" })
    assert.match(m.subject, /: Prijem <b> \$& novi$/)
    assert.ok(!m.subject.includes("\n"))
    assert.match(m.html, /Prijem &lt;b&gt; \$&amp; novi/)
    for (const s of [m.html, m.text]) {
      assert.ok(s.includes("https://www.legantis.app/dashboard/intake/f-1/submissions"))
      assert.ok(!s.includes("{form}"))
    }
  }
})
