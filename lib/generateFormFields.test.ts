import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { isContractDocumentKey, prepareContractRequest, type ContractGenerationInput } from "./contractGeneration"
import { CONTRACT_FIELD_LABELS as L } from "./contractFieldLabels"
import { ADDITIONAL_FIELDS, generateFormInput, PARTY_FIELDS, type DocumentType } from "./generateFormFields"

const TYPES = Object.keys(PARTY_FIELDS) as DocumentType[]
const parties = { party1FullName: "Alfa d.o.o.", party1Address: "Glavna 1", party2FullName: "Ana Prva", party2Address: "Druga 2" }

const request = (documentType: DocumentType, values: Record<string, string>) =>
  prepareContractRequest({
    documentKind: documentType === "employment" ? "Employment Contract" : documentType,
    documentKey: documentType,
    jurisdiction: "serbia",
    secondaryJurisdiction: null,
    language: "sr",
    documentNumber: "",
    placeOfSigning: "Beograd",
    date: "2026-12-28",
    currency: "RSD",
    courtVenue: "",
    ...generateFormInput(documentType, values),
  })

test("no type asks for a party twice: with the four party fields filled, no name or address is 'not given'", () => {
  for (const type of TYPES) {
    const lines = request(type, parties).userPrompt.split("\n")
    for (const value of Object.values(parties)) assert.equal(lines.filter((l) => l.endsWith(`: ${value}`)).length, 1, `${type}: ${value}`)
    const missing = lines.filter((l) => /not given/.test(l) && /name|party/i.test(l.split(":")[0]))
    assert.deepEqual(missing, [], type)
  }
})

test("no additional field names a person", () => {
  for (const type of TYPES) for (const f of ADDITIONAL_FIELDS[type]) assert.doesNotMatch(f.name, /Name$|^serviceProvider$/, `${type}.${f.name}`)
})

test("the same employment facts give the same request on Generate and in the wizard", () => {
  const wizard: ContractGenerationInput = {
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "serbia",
    secondaryJurisdiction: null,
    language: "sr",
    documentNumber: "",
    placeOfSigning: "Beograd",
    date: "2026-12-28",
    currency: "RSD",
    // The wizard's order: its form's fields without amounts and dates.
    details: [
      { label: L.employerName, value: "Alfa d.o.o." },
      { label: L.employerAddress, value: "Glavna 1" },
      { label: L.employeeName, value: "Ana Prva" },
      { label: L.employeeAddress, value: "Druga 2" },
      { label: L.jobTitle, value: "Komercijalista" },
      { label: L.workLocation, value: "Glavna 1" },
      { label: L.contractDuration, value: "neodređeno" },
    ],
    amounts: [{ key: "grossSalary", label: L.grossSalary, raw: "100000" }],
    dates: [{ key: "startDate", label: L.startDate, iso: "2027-02-01" }],
    courtVenue: "",
  }
  const values = { ...parties, position: "Komercijalista", workLocation: "Glavna 1", contractDuration: "neodređeno", grossSalary: "100000", startDate: "2027-02-01" }
  assert.deepEqual(request("employment", values), prepareContractRequest(wizard))
})

test("contract duration: typed, it is a given value; empty, it is a blank", () => {
  const typed = request("employment", { ...parties, contractDuration: "dve godine" })
  assert.match(typed.userPrompt, /- Contract duration: dve godine/)
  assert.ok(typed.givenValues?.includes("dve godine"))
  assert.match(request("employment", parties).userPrompt, /- Contract duration: not given — write \{\{blank\}\}/)
})

test("the route decides by contract type and refuses a request without one", () => {
  for (const type of TYPES) assert.ok(isContractDocumentKey(type), type)
  for (const bad of [undefined, null, "", "employement", "Employment"]) assert.equal(isContractDocumentKey(bad), false)
  const route = readFileSync(new URL("../app/api/ai/route.ts", import.meta.url), "utf8")
  assert.match(route, /if \(!isContractDocumentKey\(c\.documentKey\)\) return null/)
  // The checklist must not depend on the page again.
  const checklist = /const checklist =[^\n]*\n[^\n]*employmentChecklist\([^\n]*/.exec(route)?.[0] ?? ""
  assert.match(checklist, /contractSpec\.documentKey === "employment"/)
  assert.doesNotMatch(checklist, /featureType/)
})
