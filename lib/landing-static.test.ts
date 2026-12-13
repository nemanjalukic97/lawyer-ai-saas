/**
 * Which anonymous `/` requests get the prerendered copy, and in which language.
 * Run: npx tsx --test lib/landing-static.test.ts
 */
import assert from "node:assert/strict"
import test from "node:test"

import { anonymousLandingLanguage, landingStaticPath } from "./landing-static"
import { shouldServeStaticLanding } from "./supabase/proxy"

function req(url: string, method = "GET") {
  return { method, nextUrl: new URL(url, "https://www.legantis.app") } as never
}

test("anonymous GET / is served static; HEAD too", () => {
  assert.equal(shouldServeStaticLanding(req("/"), false), true)
  assert.equal(shouldServeStaticLanding(req("/", "HEAD"), false), true)
  assert.equal(shouldServeStaticLanding(req("/?utm_source=x"), false), true)
})

test("signed-in, ?signup=, POST and other paths stay dynamic", () => {
  assert.equal(shouldServeStaticLanding(req("/"), true), false)
  assert.equal(shouldServeStaticLanding(req("/?signup=success"), false), false)
  assert.equal(shouldServeStaticLanding(req("/", "POST"), false), false)
  assert.equal(shouldServeStaticLanding(req("/pricing"), false), false)
})

test("explicit cookie wins, bare cookie does not", () => {
  assert.equal(
    anonymousLandingLanguage({ languageCookie: "hr", chosenCookie: "1", acceptLanguage: "en-US" }),
    "hr",
  )
  assert.equal(
    anonymousLandingLanguage({ languageCookie: "hr", acceptLanguage: "en-US,en;q=0.9" }),
    "en",
  )
})

test("Accept-Language maps to each language; nothing means sr", () => {
  const cases: Array<[string | null, string]> = [
    ["en-GB", "en"],
    ["sr-Latn-RS", "sr"],
    ["bs", "bs"],
    ["hr-HR,en;q=0.5", "hr"],
    ["sl", "sl"],
    ["cnr", "me"],
    ["de-DE", "sr"],
    [null, "sr"],
  ]
  for (const [acceptLanguage, want] of cases) {
    assert.equal(anonymousLandingLanguage({ acceptLanguage }), want, String(acceptLanguage))
  }
  assert.equal(landingStaticPath("me"), "/landing-static/me")
})
