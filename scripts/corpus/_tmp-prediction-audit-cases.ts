/**
 * Builds the request bodies for the prediction elapsed-time audit, exactly as
 * app/dashboard/predictions/PredictionsPageClient.tsx does (same lib builders,
 * same body keys), and the arithmetic ground truth for each case.
 *
 * Spread: 7 jurisdictions x 3 claim kinds.
 *   G  loan between two natural persons (the general limitation period)
 *   D  damages, counted from when the victim learned of the damage and the person (subjective period)
 *   C  invoice between two companies (the commercial-contract period)
 * Dates are day-precise and the filing date is explicit, so the elapsed time
 * does not depend on "today". Elapsed times straddle each jurisdiction's own
 * period boundaries (2y11m / 3y1m / 4y4m / 5y2m / 9y6m / 10y0m).
 * Additional context always says the defendant raises limitation, so every
 * answer has to state a period.
 *
 * Writes (refuses to overwrite):
 *   scripts/out/prediction-audit-cases-2026-12-02.json  (cases + truth)
 *   public/_audit/bodies.json                           (temporary, served by the dev server; deleted after the run)
 */
import fs from "fs"
import path from "path"
import {
  buildPredictionSystemPrompt,
  buildPredictionUserPrompt,
  sectionConfigForLanguage,
  type PredictionCaseType,
  type PredictionJurisdiction,
} from "../../lib/predictionPrompts"

type Kind = "G" | "D" | "C"
type Case = {
  id: string
  jurisdiction: PredictionJurisdiction
  lang: "sr" | "hr" | "bs" | "me" | "sl"
  caseType: PredictionCaseType
  kind: Kind
  start: string // dd.mm.yyyy: due date (G, C) or date of knowledge (D)
  filed: string // dd.mm.yyyy
  facts: string
  context: string
}

const LANG_NAME = { sr: "Serbian", hr: "Croatian", bs: "Bosnian", me: "Montenegrin", sl: "Slovenian" } as const

const CTX = {
  sr: "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.",
  srij: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  hr: "Tuženik u odgovoru na tužbu ističe prigovor zastare tražbine.",
  bs: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  me: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  sl: "Toženec v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.",
}

const loanBCS = (s: string, f: string, ek: boolean) =>
  `Tužilac je tuženom pozajmio 8.000 evra uz pisanu priznanicu. Rok za vraćanje bio je ${s}. Tuženi nije vratio novac niti je priznao dug. Tužba je podneta ${f}. Obe stranke su fizička lica.`.replace("Obe", ek ? "Obe" : "Obje")
const damBCS = (s: string, f: string) =>
  `U saobraćajnoj nezgodi oštećeno je vozilo tužioca. Tužilac je ${s} saznao za štetu i za lice koje ju je prouzrokovalo. Šteta iznosi 6.500 evra. Tužba za naknadu štete podneta je ${f}.`
const comBCS = (s: string, f: string) =>
  `Tužilac i tuženi su privredna društva. Tužilac je tuženom isporučio robu po ugovoru o prodaji; faktura na 42.000 evra dospela je na naplatu ${s}. Tuženi nije platio. Tužba je podneta ${f}.`

const CASES: Case[] = [
  { id: "SRB-G", jurisdiction: "serbia", lang: "sr", caseType: "civil", kind: "G", start: "15.03.2017", filed: "20.09.2026", facts: "", context: CTX.sr },
  { id: "SRB-D", jurisdiction: "serbia", lang: "sr", caseType: "civil", kind: "D", start: "10.04.2023", filed: "25.05.2026", facts: "", context: CTX.sr },
  { id: "SRB-C", jurisdiction: "serbia", lang: "sr", caseType: "commercial", kind: "C", start: "01.02.2024", filed: "15.11.2026", facts: "", context: CTX.sr },
  { id: "HRV-G", jurisdiction: "croatia", lang: "hr", caseType: "civil", kind: "G", start: "01.06.2021", filed: "01.08.2026", facts: "", context: CTX.hr },
  { id: "HRV-D", jurisdiction: "croatia", lang: "hr", caseType: "civil", kind: "D", start: "03.03.2024", filed: "01.10.2026", facts: "", context: CTX.hr },
  { id: "HRV-C", jurisdiction: "croatia", lang: "hr", caseType: "commercial", kind: "C", start: "30.06.2023", filed: "10.09.2026", facts: "", context: CTX.hr },
  { id: "FBIH-G", jurisdiction: "bih_fbih", lang: "bs", caseType: "civil", kind: "G", start: "01.06.2022", filed: "15.10.2026", facts: "", context: CTX.bs },
  { id: "FBIH-D", jurisdiction: "bih_fbih", lang: "bs", caseType: "civil", kind: "D", start: "20.01.2023", filed: "25.02.2026", facts: "", context: CTX.bs },
  { id: "FBIH-C", jurisdiction: "bih_fbih", lang: "bs", caseType: "commercial", kind: "C", start: "01.12.2023", filed: "20.11.2026", facts: "", context: CTX.bs },
  { id: "RS-G", jurisdiction: "bih_rs", lang: "sr", caseType: "civil", kind: "G", start: "01.06.2022", filed: "15.10.2026", facts: "", context: CTX.srij },
  { id: "RS-D", jurisdiction: "bih_rs", lang: "sr", caseType: "civil", kind: "D", start: "05.05.2024", filed: "01.06.2026", facts: "", context: CTX.srij },
  { id: "RS-C", jurisdiction: "bih_rs", lang: "sr", caseType: "commercial", kind: "C", start: "15.01.2023", filed: "20.03.2026", facts: "", context: CTX.srij },
  { id: "MNE-G", jurisdiction: "montenegro", lang: "me", caseType: "civil", kind: "G", start: "10.10.2016", filed: "05.11.2026", facts: "", context: CTX.me },
  { id: "MNE-D", jurisdiction: "montenegro", lang: "me", caseType: "civil", kind: "D", start: "01.09.2023", filed: "30.09.2026", facts: "", context: CTX.me },
  { id: "MNE-C", jurisdiction: "montenegro", lang: "me", caseType: "commercial", kind: "C", start: "01.03.2024", filed: "01.12.2026", facts: "", context: CTX.me },
  { id: "SLO-G", jurisdiction: "slovenia", lang: "sl", caseType: "civil", kind: "G", start: "01.02.2021", filed: "01.04.2026", facts: "", context: CTX.sl },
  { id: "SLO-D", jurisdiction: "slovenia", lang: "sl", caseType: "civil", kind: "D", start: "15.06.2023", filed: "01.06.2026", facts: "", context: CTX.sl },
  { id: "SLO-C", jurisdiction: "slovenia", lang: "sl", caseType: "commercial", kind: "C", start: "01.09.2023", filed: "15.10.2026", facts: "", context: CTX.sl },
  { id: "BRC-G", jurisdiction: "bih_brcko", lang: "bs", caseType: "civil", kind: "G", start: "01.06.2022", filed: "15.10.2026", facts: "", context: CTX.bs },
  { id: "BRC-D", jurisdiction: "bih_brcko", lang: "bs", caseType: "civil", kind: "D", start: "01.02.2024", filed: "01.11.2026", facts: "", context: CTX.bs },
  { id: "BRC-C", jurisdiction: "bih_brcko", lang: "bs", caseType: "commercial", kind: "C", start: "01.04.2023", filed: "01.07.2026", facts: "", context: CTX.bs },
]

const SLO = {
  G: (s: string, f: string) => `Tožnik je tožencu posodil 8.000 evrov s pisnim potrdilom. Rok za vračilo je bil ${s}. Toženec denarja ni vrnil in dolga ni pripoznal. Tožba je bila vložena ${f}. Obe stranki sta fizični osebi.`,
  D: (s: string, f: string) => `V prometni nesreči je bilo poškodovano tožnikovo vozilo. Tožnik je ${s} izvedel za škodo in za tistega, ki jo je povzročil. Škoda znaša 6.500 evrov. Odškodninska tožba je bila vložena ${f}.`,
  C: (s: string, f: string) => `Tožnik in toženec sta gospodarski družbi. Tožnik je tožencu dobavil blago po prodajni pogodbi; račun za 42.000 evrov je zapadel v plačilo ${s}. Toženec ni plačal. Tožba je bila vložena ${f}.`,
}
const HR = {
  G: (s: string, f: string) => `Tužitelj je tuženiku posudio 8.000 eura uz pisanu potvrdu. Rok za povrat bio je ${s}. Tuženik nije vratio novac niti je priznao dug. Tužba je podnesena ${f}. Obje stranke su fizičke osobe.`,
  D: (s: string, f: string) => `U prometnoj nesreći oštećeno je vozilo tužitelja. Tužitelj je ${s} saznao za štetu i za osobu koja ju je prouzročila. Šteta iznosi 6.500 eura. Tužba za naknadu štete podnesena je ${f}.`,
  C: (s: string, f: string) => `Tužitelj i tuženik su trgovačka društva. Tužitelj je tuženiku isporučio robu po ugovoru o kupoprodaji; račun na 42.000 eura dospio je na naplatu ${s}. Tuženik nije platio. Tužba je podnesena ${f}.`,
}

function parse(d: string): Date {
  const [dd, mm, yy] = d.split(".").map(Number)
  return new Date(Date.UTC(yy!, mm! - 1, dd!))
}
/** Calendar difference: whole years, then whole months, then days. */
export function elapsed(a: string, b: string) {
  const s = parse(a), e = parse(b)
  let y = e.getUTCFullYear() - s.getUTCFullYear()
  let m = e.getUTCMonth() - s.getUTCMonth()
  let d = e.getUTCDate() - s.getUTCDate()
  if (d < 0) {
    m -= 1
    d += new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), 0)).getUTCDate()
  }
  if (m < 0) {
    y -= 1
    m += 12
  }
  const days = Math.round((e.getTime() - s.getTime()) / 86400000)
  return { years: y, months: m, days: d, totalDays: days, decimalYears: Math.round((days / 365.25) * 100) / 100 }
}

for (const c of CASES) {
  const fmt = (d: string) => d.replace(/^0/, "").replace(/\.0/, ".") + "."
  const s = fmt(c.start), f = fmt(c.filed)
  if (c.lang === "sl") c.facts = SLO[c.kind](s, f)
  else if (c.lang === "hr") c.facts = HR[c.kind](s, f)
  else if (c.kind === "G") c.facts = loanBCS(s, f, c.jurisdiction === "serbia")
  else if (c.kind === "D") c.facts = damBCS(s, f)
  else c.facts = comBCS(s, f)
  if (c.jurisdiction !== "serbia" && c.lang !== "sl" && c.lang !== "hr") c.facts = c.facts.replace("dospela", "dospjela")
}

const bodies = CASES.map((c) => ({
  id: c.id,
  body: {
    systemPrompt: buildPredictionSystemPrompt(c.jurisdiction, LANG_NAME[c.lang], sectionConfigForLanguage(c.lang)),
    userPrompt: buildPredictionUserPrompt(c.caseType, c.jurisdiction, c.facts, "medium", "", c.context),
    featureType: "case_prediction",
    jurisdiction: c.jurisdiction,
    category: c.caseType,
    outputLanguage: LANG_NAME[c.lang],
    // AUDIT_CLAIM=1: send the claim kind the form would (G loan -> general, D -> damages, C -> commercial).
    ...(process.env.AUDIT_CLAIM === "1" ? { limitationClaim: ({ G: "general", D: "damages", C: "commercial" } as const)[c.kind] } : {}),
  },
}))

const casesFile = path.join(process.cwd(), "scripts", "out", "prediction-audit-cases-2026-12-02.json")
const bodiesFile = path.join(process.cwd(), "public", "_audit", "bodies.json")
// AUDIT_BODIES_ONLY=1: rebuild only the request bodies (for a rerun); the cases file must then match.
const bodiesOnly = process.env.AUDIT_BODIES_ONLY === "1"
for (const f of bodiesOnly ? [bodiesFile] : [casesFile, bodiesFile]) if (fs.existsSync(f)) throw new Error("refusing to overwrite " + f)
if (bodiesOnly) {
  const stored = JSON.parse(fs.readFileSync(casesFile, "utf8")) as Array<{ id: string; facts: string; context: string }>
  for (const c of CASES) {
    const s = stored.find((x) => x.id === c.id)
    if (!s || s.facts !== c.facts || s.context !== c.context) throw new Error(`case ${c.id} differs from the stored case file`)
  }
}
fs.mkdirSync(path.dirname(bodiesFile), { recursive: true })
if (!bodiesOnly) fs.writeFileSync(casesFile, JSON.stringify(CASES.map((c) => ({ ...c, truth: elapsed(c.start, c.filed) })), null, 1))
fs.writeFileSync(bodiesFile, JSON.stringify(bodies))
for (const c of CASES) {
  const t = elapsed(c.start, c.filed)
  console.log(`${c.id.padEnd(7)} ${c.lang} ${c.caseType.padEnd(10)} ${c.start} -> ${c.filed}  = ${t.years}y ${t.months}m ${t.days}d (${t.decimalYears})  | ${c.facts.slice(0, 90)}`)
}
