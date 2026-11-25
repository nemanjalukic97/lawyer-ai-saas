/**
 * Smoke test for typed contract generation: the real prompt builders, the
 * real statute retrieval, the real model call with JSON mode, the real
 * validate-and-retry loop, and the real renderers.
 *
 * It does NOT exercise the forms (optional propertyAddress, required
 * placeOfSigning, the wizard's step-3 check, the currency select) or the
 * /api/ai HTTP layer (auth, plan limits, usage logging). Those need a
 * signed-in click-through.
 *
 * Needs OPENAI_API_KEY, NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and
 * SUPABASE_SERVICE_ROLE_KEY in .env.local. Values are never printed.
 *
 * Run: npx tsx scripts/contract-render-smoke.ts [outDir] [caseId …]
 * Writes <outDir>/<case>.{json,html,docx,txt} and attempts.json.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { config } from "dotenv"

const here = process.cwd()
for (const candidate of [path.join(here, ".env.local"), path.join(here, "..", "..", "..", ".env.local")]) {
  if (existsSync(candidate)) {
    config({ path: candidate, quiet: true })
    break
  }
}

type Case = {
  id: string
  documentKind: string
  documentKey: "lease" | "employment"
  jurisdiction: import("../lib/contractGeneration").ContractJurisdiction
  language: import("../lib/contractDocument").ContractLanguage
  category: string
  documentNumber: string
  place: string
  details: Array<{ label: string; value: string }>
  amounts: Array<{ key: string; label: string; raw: string }>
  /** Picked dates (ISO), sent as {{date:key}} placeholders like the forms do. */
  dates: Array<{ key: string; label: string; iso: string }>
  courtVenue: string
}

const CASES: Case[] = [
  {
    id: "rs-lease",
    documentKind: "Lease/Rental Agreement",
    documentKey: "lease",
    jurisdiction: "bih_rs",
    language: "sr",
    category: "civil",
    documentNumber: "",
    place: "Bijeljina",
    details: [
      { label: "Landlord full name", value: "Marko Marković" },
      { label: "Landlord address", value: "Njegoševa 12, 76300 Bijeljina" },
      { label: "Tenant full name", value: "Jovana Petrović" },
      { label: "Tenant address", value: "Karađorđeva 5, 76330 Ugljevik" },
      { label: "Property address", value: "" },
      { label: "Lease duration", value: "12 mjeseci" },
    ],
    dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "2026-12-01" }],
    amounts: [
      { key: "monthlyRent", label: "Monthly rent", raw: "800" },
      { key: "depositAmount", label: "Deposit amount", raw: "1.600" },
    ],
    courtVenue: "",
  },
  {
    id: "rs-employment",
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "bih_rs",
    language: "sr",
    category: "labor",
    documentNumber: "RU-17/2026",
    place: "Banja Luka",
    details: [
      { label: "Employer full name", value: "Drina Soft d.o.o." },
      { label: "Employer address", value: "Vidovdanska 2, 78000 Banja Luka" },
      { label: "Employee full name", value: "Nikola Savić" },
      { label: "Employee address", value: "Cara Lazara 14, 78000 Banja Luka" },
      { label: "Job title", value: "Programer" },
      { label: "Place of work (full address)", value: "Kralja Petra I Karađorđevića 83, 78000 Banja Luka" },
      { label: "Contract duration", value: "neodređeno vrijeme" },
    ],
    dates: [{ key: "startDate", label: "Start date", iso: "2027-01-04" }],
    amounts: [{ key: "grossSalary", label: "Gross monthly salary", raw: "2.450,00" }],
    courtVenue: "",
  },
  {
    id: "fbih-employment",
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "bih_fbih",
    language: "bs",
    category: "labor",
    documentNumber: "UR-08/2026",
    place: "Sarajevo",
    details: [
      { label: "Employer full name", value: "Bosna Tech d.o.o." },
      { label: "Employer address", value: "Zmaja od Bosne 7, 71000 Sarajevo" },
      { label: "Employee full name", value: "Amra Hodžić" },
      { label: "Employee address", value: "Titova 18, 71000 Sarajevo" },
      { label: "Job title", value: "Projektni menadžer" },
      { label: "Place of work (full address)", value: "Zmaja od Bosne 7, 71000 Sarajevo" },
      { label: "Contract duration", value: "određeno vrijeme od 12 mjeseci" },
    ],
    // August: Bosnian writes "augusta" (Serbian and Montenegrin "avgusta").
    dates: [{ key: "startDate", label: "Start date", iso: "2027-08-02" }],
    amounts: [{ key: "grossSalary", label: "Gross monthly salary", raw: "2.100" }],
    courtVenue: "",
  },
  {
    id: "me-lease-sr",
    documentKind: "Lease/Rental Agreement",
    documentKey: "lease",
    jurisdiction: "montenegro",
    language: "sr",
    category: "civil",
    documentNumber: "",
    place: "Podgorica",
    details: [
      { label: "Landlord full name", value: "Milan Vujović" },
      { label: "Landlord address", value: "Bulevar Svetog Petra Cetinjskog 21, 81000 Podgorica" },
      { label: "Tenant full name", value: "Ivana Radović" },
      { label: "Tenant address", value: "Njegoševa 14, 81250 Cetinje" },
      { label: "Property address", value: "Ulica slobode 40, stan 3, 81000 Podgorica" },
      { label: "Lease duration", value: "12 mjeseci" },
    ],
    dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "2027-01-01" }],
    amounts: [
      { key: "monthlyRent", label: "Monthly rent", raw: "1.250" },
      { key: "depositAmount", label: "Deposit amount", raw: "2.500" },
    ],
    courtVenue: "",
  },
  {
    id: "si-employment-hr",
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "slovenia",
    language: "hr",
    category: "labor",
    documentNumber: "PZ-2026/052",
    place: "Ljubljana",
    details: [
      { label: "Employer full name", value: "Kras Digital d.o.o." },
      { label: "Employer address", value: "Dunajska cesta 156, 1000 Ljubljana" },
      { label: "Employee full name", value: "Petra Kovačević" },
      { label: "Employee address", value: "Celovška cesta 25, 1000 Ljubljana" },
      { label: "Job title", value: "Računovođa" },
      { label: "Place of work (full address)", value: "Dunajska cesta 156, 1000 Ljubljana" },
      { label: "Contract duration", value: "neodređeno vrijeme" },
    ],
    dates: [{ key: "startDate", label: "Start date", iso: "2027-01-11" }],
    amounts: [{ key: "grossSalary", label: "Gross monthly salary", raw: "1.250,00" }],
    courtVenue: "",
  },
  {
    id: "serbia-lease",
    documentKind: "Lease/Rental Agreement",
    documentKey: "lease",
    jurisdiction: "serbia",
    language: "sr",
    category: "civil",
    documentNumber: "12/2026",
    place: "Novi Sad",
    details: [
      { label: "Landlord full name", value: "Dragan Ilić" },
      { label: "Landlord address", value: "Zmaj Jovina 3, 21000 Novi Sad" },
      { label: "Tenant full name", value: "Milica Stojanović" },
      { label: "Tenant address", value: "Kneza Miloša 20, 11000 Beograd" },
      { label: "Property address", value: "Bulevar oslobođenja 45, stan 7, 21000 Novi Sad" },
      { label: "Lease duration", value: "24 meseca" },
    ],
    dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "2027-01-01" }],
    amounts: [
      { key: "monthlyRent", label: "Monthly rent", raw: "45.000" },
      { key: "depositAmount", label: "Deposit amount", raw: "90.000" },
    ],
    courtVenue: "Osnovni sud u Novom Sadu",
  },
  {
    id: "serbia-employment",
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "serbia",
    language: "sr",
    category: "labor",
    documentNumber: "",
    place: "Beograd",
    details: [
      { label: "Employer full name", value: "Sava Logistika d.o.o." },
      { label: "Employer address", value: "Bulevar Mihajla Pupina 10, 11070 Novi Beograd" },
      { label: "Employee full name", value: "Stefan Jovanović" },
      { label: "Employee address", value: "Takovska 31, 11000 Beograd" },
      { label: "Job title", value: "Referent logistike" },
      { label: "Place of work (full address)", value: "Bulevar Mihajla Pupina 10, 11070 Novi Beograd" },
      { label: "Contract duration", value: "određeno vreme od 12 meseci" },
    ],
    dates: [{ key: "startDate", label: "Start date", iso: "2027-02-01" }],
    amounts: [{ key: "grossSalary", label: "Gross monthly salary", raw: "185.000" }],
    courtVenue: "",
  },
  {
    id: "slovenia-employment",
    documentKind: "Employment Contract",
    documentKey: "employment",
    jurisdiction: "slovenia",
    language: "sl",
    category: "labor",
    documentNumber: "PZ-2026/041",
    place: "Ljubljana",
    details: [
      { label: "Employer full name", value: "Kras Digital d.o.o." },
      { label: "Employer address", value: "Dunajska cesta 156, 1000 Ljubljana" },
      { label: "Employee full name", value: "Maja Novak" },
      { label: "Employee address", value: "Celovška cesta 25, 1000 Ljubljana" },
      { label: "Job title", value: "Računovodja" },
      { label: "Place of work (full address)", value: "Dunajska cesta 156, 1000 Ljubljana" },
      { label: "Contract duration", value: "nedoločen čas" },
    ],
    dates: [{ key: "startDate", label: "Start date", iso: "2027-01-11" }],
    amounts: [{ key: "grossSalary", label: "Gross monthly salary", raw: "2.850,50" }],
    courtVenue: "",
  },
  {
    id: "me-lease-me",
    documentKind: "Lease/Rental Agreement",
    documentKey: "lease",
    jurisdiction: "montenegro",
    language: "me",
    category: "civil",
    documentNumber: "UZ-04/2026",
    place: "Nikšić",
    details: [
      { label: "Landlord full name", value: "Dragan Šćepanović" },
      { label: "Landlord address", value: "Njegoševa 30, 81400 Nikšić" },
      { label: "Tenant full name", value: "Jelena Vukčević" },
      { label: "Tenant address", value: "Vuka Karadžića 9, 81000 Podgorica" },
      { label: "Property address", value: "Trg slobode 5, stan 7, 81400 Nikšić" },
      { label: "Lease duration", value: "24 mjeseca" },
    ],
    dates: [{ key: "leaseStartDate", label: "Lease start date", iso: "2027-02-01" }],
    amounts: [
      { key: "monthlyRent", label: "Monthly rent", raw: "650" },
      { key: "depositAmount", label: "Deposit amount", raw: "1.300" },
    ],
    courtVenue: "",
  },
]

async function main() {
  for (const name of ["OPENAI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) {
    if (!process.env[name]) throw new Error(`${name} is not set (looked in .env.local)`)
  }

  // Imported after dotenv so the clients see the environment.
  const { callAI } = await import("../lib/openai")
  const { retrieveLegalContext } = await import("../lib/legalRag")
  const {
    buildContractRagSystemPrompt,
    DEFAULT_CURRENCY_BY_JURISDICTION,
    generateContractDocument,
    prepareContractRequest,
    toStoredContract,
  } = await import("../lib/contractGeneration")
  const { buildContractDocx, renderContractPlainText, renderContractPrintHtml } = await import("../lib/contractRender")
  const { Packer } = await import("docx")

  const [outArg, ...only] = process.argv.slice(2)
  const outDir = path.resolve(outArg ?? ".contract-smoke")
  mkdirSync(outDir, { recursive: true })
  const cases = only.length ? CASES.filter((c) => only.includes(c.id)) : CASES
  const attemptsLog: Record<string, unknown> = {}

  for (const c of cases) {
    const prepared = prepareContractRequest({
      documentKind: c.documentKind,
      documentKey: c.documentKey,
      jurisdiction: c.jurisdiction,
      secondaryJurisdiction: null,
      language: c.language,
      documentNumber: c.documentNumber,
      placeOfSigning: c.place,
      date: "2026-11-24",
      currency: DEFAULT_CURRENCY_BY_JURISDICTION[c.jurisdiction],
      details: c.details,
      amounts: c.amounts,
      dates: c.dates,
      courtVenue: c.courtVenue,
    })

    // Same retrieval the route runs for contract_generation: the user prompt as
    // the statute query, k = 7, category as a hint.
    let systemPrompt = prepared.systemPrompt
    let chunks = 0
    try {
      const rag = await retrieveLegalContext(prepared.userPrompt, c.jurisdiction, {
        category: c.category,
        categoryMode: "hint",
        k: 7,
      })
      chunks = rag.chunks.length
      systemPrompt = buildContractRagSystemPrompt(
        prepared.systemPrompt,
        rag.chunks.length ? rag.contextBlock : "(no provisions retrieved)",
        c.jurisdiction,
      )
    } catch (e) {
      console.warn(`[${c.id}] retrieval failed, continuing without it: ${e instanceof Error ? e.message : String(e)}`)
    }

    const result = await generateContractDocument({
      call: (s, u) => callAI({ systemPrompt: s, userPrompt: u, maxTokens: 8000, jsonMode: true }),
      systemPrompt,
      userPrompt: prepared.userPrompt,
      validation: prepared.validation,
      fixed: prepared.fixed,
      log: (a) => console.log(`[${c.id}] attempt ${a.attempt}: ${a.ok ? "valid" : `invalid — ${a.errors.join(" | ")}`}`),
    })
    attemptsLog[c.id] = { chunks, attempts: result.attempts, tokensUsed: result.tokensUsed, costUsd: result.costUsd }

    if (!("document" in result)) {
      console.error(`[${c.id}] FAILED after retry`)
      continue
    }

    const stored = toStoredContract(result.document, c.language, prepared.amounts, c.courtVenue, prepared.dates)
    writeFileSync(path.join(outDir, `${c.id}.json`), JSON.stringify(stored, null, 2))
    writeFileSync(path.join(outDir, `${c.id}.html`), renderContractPrintHtml(stored, c.id))
    writeFileSync(path.join(outDir, `${c.id}.txt`), renderContractPlainText(stored))
    writeFileSync(path.join(outDir, `${c.id}.docx`), await Packer.toBuffer(buildContractDocx(stored)))
    console.log(`[${c.id}] ok — ${result.document.articles.length} articles, ${chunks} statute chunks, ${result.tokensUsed} tokens`)
  }

  writeFileSync(path.join(outDir, "attempts.json"), JSON.stringify(attemptsLog, null, 2))
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
