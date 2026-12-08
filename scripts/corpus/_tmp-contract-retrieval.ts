/**
 * READ-ONLY, no model call. What the contract generator retrieves today.
 *
 * Wizard path (app/dashboard/contracts/ContractsWizardPage.tsx → /api/ai, featureType
 * contract_generation): prepareContractRequest builds the userPrompt from the wizard's
 * fields; the route retrieves with retrieveLegalContext(userPrompt, jurisdiction,
 * { category, categoryMode: "hint", k: 7 }) and puts ragResult.contextBlock into the
 * contract system prompt. Category per type is the wizard's contractCategoryMap.
 *
 * Generate-page path for employment (app/dashboard/generate/GeneratePageClient.tsx,
 * document_generation): the short retrievalQueryForDocument query, k 6, keyword channel on.
 *
 * 6 types × 7 jurisdictions + 7 generate-page employment runs. Embeddings are computed
 * (cheap, not the daily AI cap); IDF persist is disabled; nothing is logged.
 * Output: scripts/out/contract-retrieval-2026-12-07.json (refuses to overwrite).
 */
import path from "path"
import fs from "fs"
import dotenv from "dotenv"

const ENV_DIR = process.env.ENV_DIR ?? process.cwd()
dotenv.config({ path: path.join(ENV_DIR, "scripts", "outreach", ".env"), quiet: true })
dotenv.config({ path: path.join(ENV_DIR, ".env.local"), quiet: true })
process.env.LEGAL_IDF_PERSIST_DISABLED = "1"
const OUT = path.join(process.cwd(), "scripts", "out", "contract-retrieval-2026-12-07.json")

type J = "serbia" | "croatia" | "bih_fbih" | "bih_rs" | "bih_brcko" | "montenegro" | "slovenia"
type T = "employment" | "service" | "sales" | "lease" | "nda" | "partnership"
const JS: J[] = ["serbia", "croatia", "bih_fbih", "bih_rs", "bih_brcko", "montenegro", "slovenia"]
const TYPES: T[] = ["employment", "service", "sales", "lease", "nda", "partnership"]
const LANG: Record<J, string> = { serbia: "sr", croatia: "hr", bih_fbih: "bs", bih_rs: "sr", bih_brcko: "bs", montenegro: "me", slovenia: "sl" }
const PLACE: Record<J, string> = { serbia: "Beograd", croatia: "Zagreb", bih_fbih: "Sarajevo", bih_rs: "Banja Luka", bih_brcko: "Brčko", montenegro: "Podgorica", slovenia: "Ljubljana" }

// Copied from ContractsWizardPage.tsx (the page module is a client component).
const LABELS: Record<string, string> = {
  employerName: "Employer full name", employerAddress: "Employer address", employeeName: "Employee full name",
  employeeAddress: "Employee address", jobTitle: "Job title", startDate: "Start date", grossSalary: "Gross monthly salary",
  workLocation: "Place of work (full address)", contractDuration: "Contract duration", clientName: "Client full name",
  clientAddress: "Client address", serviceProviderName: "Service provider full name", serviceProviderAddress: "Service provider address",
  serviceDescription: "Service description", paymentAmount: "Payment amount", paymentSchedule: "Payment schedule", endDate: "End date",
  sellerName: "Seller full name", sellerAddress: "Seller address", buyerName: "Buyer full name", buyerAddress: "Buyer address",
  itemDescription: "Item description", purchasePrice: "Purchase price", paymentTerms: "Payment terms", deliveryDate: "Delivery date",
  landlordName: "Landlord full name", landlordAddress: "Landlord address", tenantName: "Tenant full name", tenantAddress: "Tenant address",
  propertyAddress: "Property address", monthlyRent: "Monthly rent", depositAmount: "Deposit amount", leaseStartDate: "Lease start date",
  leaseDuration: "Lease duration", courtVenue: "Court venue", disclosingParty: "Disclosing party", disclosingPartyAddress: "Disclosing party address",
  receivingParty: "Receiving party", receivingPartyAddress: "Receiving party address", purpose: "Purpose",
  confidentialInfoDescription: "Confidential information", duration: "Duration", partner1Name: "Partner 1 full name",
  partner1Address: "Partner 1 address", partner2Name: "Partner 2 full name", partner2Address: "Partner 2 address",
  businessPurpose: "Business purpose", profitSplit: "Profit split",
}
const AMOUNTS: Record<T, string[]> = { employment: ["grossSalary"], service: ["paymentAmount"], sales: ["purchasePrice"], lease: ["monthlyRent", "depositAmount"], nda: [], partnership: [] }
const DATES: Record<T, string[]> = { employment: ["startDate"], service: ["startDate", "endDate"], sales: ["deliveryDate"], lease: ["leaseStartDate"], nda: [], partnership: ["startDate"] }
const CATEGORY: Record<T, string> = { employment: "labor", sales: "civil", nda: "confidentiality", service: "civil", lease: "civil", partnership: "commercial" }
const KIND: Record<T, string> = { employment: "Employment Contract", service: "Service Agreement", sales: "Sales Contract", lease: "Lease/Rental Agreement", nda: "NDA", partnership: "Partnership Agreement" }

/** What a lawyer would type: e = ekavian Serbian, i = ijekavian, s = Slovenian. */
function values(t: T, j: J): Record<string, string> {
  const v = j === "slovenia" ? "s" : j === "serbia" || j === "bih_rs" ? "e" : "i"
  const pick = (e: string, i: string, s: string) => (v === "e" ? e : v === "i" ? i : s)
  const city = PLACE[j]
  const addr = (n: number) => pick(`Glavna ulica ${n}, ${city}`, `Glavna ulica ${n}, ${city}`, `Glavna ulica ${n}, ${city}`)
  switch (t) {
    case "employment":
      return { employerName: pick("Alfa d.o.o.", "Alfa d.o.o.", "Alfa d.o.o."), employerAddress: addr(1), employeeName: pick("Marko Marković", "Marko Marković", "Marko Novak"), employeeAddress: addr(2), jobTitle: pick("Komercijalista", "Komercijalista", "Komercialist"), startDate: "2027-01-04", grossSalary: "1500", workLocation: addr(1), contractDuration: pick("Neodređeno vreme", "Neodređeno vrijeme", "Nedoločen čas") }
    case "service":
      return { clientName: "Alfa d.o.o.", clientAddress: addr(1), serviceProviderName: "Beta d.o.o.", serviceProviderAddress: addr(3), serviceDescription: pick("Održavanje računarske opreme i mreže", "Održavanje računalne opreme i mreže", "Vzdrževanje računalniške opreme in omrežja"), paymentAmount: "800", paymentSchedule: pick("Mesečno, do 10. u mesecu", "Mjesečno, do 10. u mjesecu", "Mesečno, do 10. v mesecu"), startDate: "2027-01-04", endDate: "2027-12-31" }
    case "sales":
      return { sellerName: pick("Petar Petrović", "Petar Petrović", "Janez Kranjc"), sellerAddress: addr(4), buyerName: pick("Jovan Jovanović", "Ivan Ivić", "Miha Zupan"), buyerAddress: addr(5), itemDescription: pick("Polovni putnički automobil Škoda Octavia, 2019. godište", "Rabljeni osobni automobil Škoda Octavia, 2019. godište", "Rabljen osebni avtomobil Škoda Octavia, letnik 2019"), purchasePrice: "9500", paymentTerms: pick("Jednokratno pre predaje vozila", "Jednokratno prije predaje vozila", "Enkratno pred izročitvijo vozila"), deliveryDate: "2027-01-15" }
    case "lease":
      return { landlordName: pick("Petar Petrović", "Petar Petrović", "Janez Kranjc"), landlordAddress: addr(4), tenantName: pick("Jovan Jovanović", "Ivan Ivić", "Miha Zupan"), tenantAddress: addr(5), propertyAddress: pick(`Stan, Glavna ulica 7, ${city}`, `Stan, Glavna ulica 7, ${city}`, `Stanovanje, Glavna ulica 7, ${city}`), monthlyRent: "400", depositAmount: "800", leaseStartDate: "2027-01-01", leaseDuration: pick("12 meseci", "12 mjeseci", "12 mesecev"), courtVenue: "" }
    case "nda":
      return { disclosingParty: "Alfa d.o.o.", disclosingPartyAddress: addr(1), receivingParty: "Beta d.o.o.", receivingPartyAddress: addr(3), purpose: pick("Pregovori o zajedničkom poslovnom projektu", "Pregovori o zajedničkom poslovnom projektu", "Pogajanja o skupnem poslovnem projektu"), confidentialInfoDescription: pick("Poslovni planovi, cenovnici i podaci o kupcima", "Poslovni planovi, cjenici i podaci o kupcima", "Poslovni načrti, ceniki in podatki o strankah"), duration: pick("3 godine", "3 godine", "3 leta") }
    case "partnership":
      return { partner1Name: "Alfa d.o.o.", partner1Address: addr(1), partner2Name: "Beta d.o.o.", partner2Address: addr(3), businessPurpose: pick("Zajedničko obavljanje ugostiteljske delatnosti", "Zajedničko obavljanje ugostiteljske djelatnosti", "Skupno opravljanje gostinske dejavnosti"), profitSplit: "50", startDate: "2027-01-04" }
  }
}

function wizardInput(t: T, j: J) {
  const data = values(t, j)
  const amountKeys = new Set(AMOUNTS[t])
  const dateKeys = new Set(DATES[t])
  const details: Array<{ label: string; value: string }> = []
  for (const [key, value] of Object.entries(data)) {
    if (amountKeys.has(key) || dateKeys.has(key) || key === "courtVenue") continue
    details.push({ label: LABELS[key] ?? key, value: key === "profitSplit" && value ? `${value}%` : value })
  }
  return {
    details,
    amounts: [...amountKeys].map((key) => ({ key, label: LABELS[key] ?? key, raw: data[key] ?? "" })),
    dates: [...dateKeys].map((key) => ({ key, label: LABELS[key] ?? key, iso: data[key] ?? "" })),
    courtVenue: t === "lease" ? data.courtVenue ?? "" : "",
  }
}

async function main() {
  if (fs.existsSync(OUT)) throw new Error("refusing to overwrite " + OUT)
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { prepareContractRequest, DEFAULT_CURRENCY_BY_JURISDICTION } = require("../../lib/contractGeneration")
  const { retrieveLegalContext } = require("../../lib/legalRag")
  const { retrievalQueryForDocument } = require("../../lib/documentRetrievalQuery")
  /* eslint-enable @typescript-eslint/no-require-imports */
  const out: any[] = []
  const row = (c: any, i: number) => ({
    rank: i + 1, id: c.id, law: c.law_name_local, art: c.article_num, exc: c.is_excerpt ?? null, cat: c.law_category,
    sim: Math.round(c.similarity * 1000) / 1000, ch: c.matchChannel ?? "vector",
    start: String(c.text_local || c.text || "").replace(/\s+/g, " ").slice(0, 160),
  })
  for (const j of JS) {
    for (const t of TYPES) {
      const w = wizardInput(t, j)
      const prepared = prepareContractRequest({
        documentKind: KIND[t], documentKey: t, jurisdiction: j, secondaryJurisdiction: null, language: LANG[j],
        documentNumber: null, placeOfSigning: PLACE[j], date: "2026-12-07", currency: DEFAULT_CURRENCY_BY_JURISDICTION[j],
        details: w.details, amounts: w.amounts, dates: w.dates, courtVenue: w.courtVenue, additionalInstructions: "",
      })
      const res = await retrieveLegalContext(prepared.userPrompt, j, { category: CATEGORY[t], categoryMode: "hint", k: 7 })
      out.push({ path: "wizard", jurisdiction: j, type: t, category: CATEGORY[t], query: prepared.userPrompt, confidence: res.confidence, chunks: res.chunks.map(row) })
      console.error("wizard", j.padEnd(10), t.padEnd(11), res.chunks.length, res.chunks.slice(0, 3).map((c: any) => `${String(c.law_name_local).slice(0, 34)} ${c.article_num}`).join(" | "))
    }
    const q = retrievalQueryForDocument("employment", j)
    if (q) {
      const res = await retrieveLegalContext(q, j, { category: "labor", categoryMode: "hint", k: 6, runKeywordChannel: true })
      out.push({ path: "generate-short", jurisdiction: j, type: "employment", category: "labor", query: q, confidence: res.confidence, chunks: res.chunks.map(row) })
      console.error("generate", j.padEnd(10), "employment ", res.chunks.length, `"${q}"`)
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.error("wrote", OUT)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
