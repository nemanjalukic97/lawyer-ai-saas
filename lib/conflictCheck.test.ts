import assert from "node:assert/strict"
import { test } from "node:test"

import {
  formerClients,
  matchClients,
  matchDocuments,
  matchIntake,
  matchTitled,
  type ClientLogRow,
  type ClientRow,
} from "./conflictCheck"
import { PARTY_FIELDS } from "./generateFormFields"
import { parseNameQuery } from "./nameMatch"

const q = parseNameQuery("Markovic Marko")
const row = { created_at: "2026-01-01", deleted_at: null }
const log = (action: string, id: string, description: string, metadata: unknown = null): ClientLogRow => ({
  action,
  entity_id: id,
  description,
  metadata,
  created_at: "2026-05-01",
})

test("a deleted client is found from the activity log, and marked", () => {
  const entries = [
    log("client.deleted", "a", "Marko Marković"),
    log("client.created", "a", "Marko Marković", { email: "info@example.test", company_name: "Alfa d.o.o." }),
    log("client.created", "b", "Ana Anić"),
  ]
  const former = formerClients(entries, [])
  assert.equal(former.length, 1)
  const [match] = matchClients(former, q)
  assert.equal(match.deletedAt, "2026-05-01")
  assert.equal(matchClients(former, parseNameQuery("Alfa")).length, 1, "by the company in the creation entry")
  assert.equal(matchClients(former, parseNameQuery("Ana")).length, 0)
})

test("a client who still exists is not also a former one, and two entries make one client", () => {
  const entries = [log("client.deleted", "a", "Marko Marković"), log("client.deleted", "a", "Marko Marković")]
  assert.equal(formerClients(entries, []).length, 1)
  const live: ClientRow = { ...row, id: "a", name: "Marko Marković", company_name: null, email: null }
  assert.equal(formerClients(entries, [live]).length, 0)
})

test("an intake answer is found by the person and by the other side in the description", () => {
  const data = { full_name: "Ana Anić", email: "ana@example.test", matter_description: "Spor protiv Marka Markovića." }
  const rows = [{ id: "i", submitted_at: "2026-01-01", data }]
  assert.equal(matchIntake(rows, q)[0].title, "Ana Anić")
  assert.equal(matchIntake(rows, parseNameQuery("Анић Ана")).length, 1)
  assert.equal(matchIntake(rows, parseNameQuery("Petar Petrović")).length, 0)
  assert.equal(matchIntake([{ id: "x", submitted_at: null, data: null }], q).length, 0)
})

test("every party name field of Generate is read, under old names too, and no address", () => {
  const doc = (form: unknown) => matchDocuments([{ ...row, id: "d", title: "NDA", document_type: "nda", form }], q)
  const names = Object.values(PARTY_FIELDS).flat().map((f) => f.name)
  for (const field of [...names, "party1", "party2", "employerName", "tenantName", "principalName"]) {
    assert.equal(doc({ [field]: "Marko Marković" }).length, /Address$/.test(field) ? 0 : 1, field)
  }
  assert.equal(doc(null).length, 0)
  assert.equal(doc({ jobTitle: "Marko Marković" }).length, 0)
})

test("matters and deadlines are read by title and description", () => {
  const of = (title: string, description: string | null) =>
    matchTitled("matters", [{ ...row, id: "m", title, description }], q).length
  assert.equal(of("Marković Marko / razvod", null), 1)
  assert.equal(of("Razvod", "Tužba protiv Marka Markovića"), 1)
  assert.equal(of("Marko Petrović", "Ana Marković"), 0)
})
