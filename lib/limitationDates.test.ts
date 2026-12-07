/** The start dates by role and the route's check of what the form sends (2026-12-07). */
import test from "node:test"
import assert from "node:assert/strict"
import { isoToYmd, parseDmy, quoteHoldsDate, readWireRoleDates, roleForPeriod, usesRoleDates, ymdToIso } from "./limitationDates"

const CASE = "Key Facts: Tužilac je tuženom 1.3.2014. pozajmio 10.000 evra. Rok za vraćanje bio je 1.3.2015. Tužba je podneta 1.12.2026."

test("roles: which kinds use them and which period runs from which role", () => {
  for (const k of ["general", "rent", "court_established", "commercial", "damages"] as const) assert.equal(usesRoleDates(k), true, k)
  for (const k of ["insurance", "utilities", "periodic", "periodic_right", "criminal_damages"] as const) assert.equal(usesRoleDates(k), false, k)
  assert.equal(usesRoleDates(null), false)
  assert.equal(roleForPeriod("damages", { value: 3, unit: "year" }), "knowledge")
  assert.equal(roleForPeriod("damages", { value: 5, unit: "year" }), "damageArose")
  assert.equal(roleForPeriod("damages", { value: 15, unit: "year" }), null)
  assert.equal(roleForPeriod("general", { value: 10, unit: "year" }), "maturity")
  assert.equal(roleForPeriod("insurance", { value: 3, unit: "year" }), null)
})

test("dates: d.m.yyyy and the date input's yyyy-mm-dd, invalid days refused", () => {
  assert.deepEqual(parseDmy("1.3.2015."), { day: 1, month: 3, year: 2015 })
  assert.equal(parseDmy("31.2.2015"), null)
  assert.equal(parseDmy("3/1/2015"), null)
  assert.equal(ymdToIso({ day: 1, month: 3, year: 2015 }), "2015-03-01")
  assert.deepEqual(isoToYmd("2015-03-01"), { day: 1, month: 3, year: 2015 })
  assert.equal(isoToYmd("2015-02-30"), null)
  assert.equal(quoteHoldsDate("Rok za vraćanje bio je 1.3.2015.", { day: 1, month: 3, year: 2015 }, CASE), true)
  assert.equal(quoteHoldsDate("Rok za vraćanje bio je 1.3.2015.", { day: 1, month: 3, year: 2014 }, CASE), false)
  assert.equal(quoteHoldsDate("dug je dospeo 1.3.2015.", { day: 1, month: 3, year: 2015 }, CASE), false)
  // A quote shortened with "..." (live 2026-12-07, SRB-B): each piece verbatim, in order.
  const WORKS = "Tuženi je 15.11.2020 izvodio građevinske radove na susednoj parceli i pri tome oštetio temelje kuće tužioca."
  const nov = { day: 15, month: 11, year: 2020 }
  assert.equal(quoteHoldsDate("15.11.2020 izvodio građevinske radove ... oštetio temelje kuće", nov, WORKS), true)
  assert.equal(quoteHoldsDate("15.11.2020 izvodio građevinske radove … oštetio temelje kuće", nov, WORKS), true)
  assert.equal(quoteHoldsDate("oštetio temelje kuće ... 15.11.2020 izvodio", nov, WORKS), false)
  assert.equal(quoteHoldsDate("15.11.2020 izvodio radove ... srušio zid", nov, WORKS), false)
  assert.equal(quoteHoldsDate("15.11.2020 ... a", nov, WORKS), false)
})

test("route check: a user date stands as typed; a derived date only with a quote in the text that states it", () => {
  const got = readWireRoleDates(
    {
      maturity: { date: "1.3.2015", source: "derived", quotes: ["Rok za vraćanje bio je 1.3.2015."] },
      knowledge: { date: "2.2.2020", source: "user" },
      damageArose: { date: "1.3.2014", source: "derived", quotes: ["zabeleženo 1.3.2014. u zapisniku"] },
    },
    CASE,
  )
  assert.deepEqual(Object.keys(got).sort(), ["knowledge", "maturity"])
  assert.equal(got.maturity!.source, "derived")
  assert.equal(got.knowledge!.source, "user")
  // A derived date its quote does not state, a bad date, an unknown source, junk: dropped.
  assert.deepEqual(readWireRoleDates({ maturity: { date: "1.3.2016", source: "derived", quotes: ["Rok za vraćanje bio je 1.3.2015."] } }, CASE), {})
  assert.deepEqual(readWireRoleDates({ maturity: { date: "32.1.2015", source: "user" } }, CASE), {})
  assert.deepEqual(readWireRoleDates({ maturity: { date: "1.3.2015", source: "model" } }, CASE), {})
  assert.deepEqual(readWireRoleDates("maturity=1.3.2015", CASE), {})
  assert.deepEqual(readWireRoleDates(undefined, CASE), {})
})
