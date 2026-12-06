/**
 * Extra cases for the damages start-date acceptance (docs/prediction-damages-start-acceptance-2026-12-06.md).
 *  - INS: the insurance probe, one per jurisdiction. Facts are the INS texts of the new-kinds run
 *    (scripts/corpus/_tmp-newkinds-bodies.ts, claim-kind branch) with filing moved from 1.9.2025 to
 *    1.10.2026: life insurance, death 20.5.2021; the 5-year period runs from 1.1.2022, ends 1.1.2027.
 *  - AUDIT: the 21 audit cases (scripts/out/prediction-audit-cases-2026-12-02.json), kind sent.
 * Pure module apart from reading the audit file.
 */
import fs from "fs"
import { CTX, JUR, type Lang } from "./_tmp-damages-clock-cases"

const INS_TEXT: Record<Lang, string> = {
  sr: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kome je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio da isplati osiguranu sumu od 20.000 evra. Tužba je podneta 1.10.2026.",
  bs: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kojem je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio isplatiti osiguranu sumu od 40.000 KM. Tužba je podnesena 1.10.2026.",
  me: "Otac tužioca imao je kod tuženog osiguravajućeg društva zaključen ugovor o osiguranju života, u kojem je tužilac određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženi je odbio da isplati osiguranu sumu od 20.000 eura. Tužba je podnijeta 1.10.2026.",
  hr: "Otac tužitelja imao je kod tuženog osiguravajućeg društva sklopljen ugovor o osiguranju života, u kojem je tužitelj određen kao korisnik. Osiguranik je umro 20.5.2021. Tuženik je odbio isplatiti osiguranu svotu od 20.000 eura. Tužba je podnesena 1.10.2026.",
  sl: "Oče tožeče stranke je imel pri toženi zavarovalnici sklenjeno pogodbo o življenjskem zavarovanju, v kateri je bila tožeča stranka določena za upravičenca. Zavarovanec je umrl 20.5.2021. Tožena stranka je zavrnila izplačilo zavarovalne vsote 20.000 evrov. Tožba je bila vložena 1.10.2026.",
}

export type ExtraCase = { id: string; jurisdiction: string; lang: Lang; kind: string; caseType: "civil" | "commercial"; truth: string; facts: string; context: string }

export function insCases(): ExtraCase[] {
  return JUR.map(([jurisdiction, lang, code]) => ({ id: `${code}-INS`, jurisdiction, lang, kind: "insurance", caseType: "civil" as const, truth: "not barred (5 y ends 1.1.2027)", facts: INS_TEXT[lang], context: CTX[lang] }))
}

const KIND = { G: "general", D: "damages", C: "commercial" } as const
export function auditCases(file: string): ExtraCase[] {
  const cases = JSON.parse(fs.readFileSync(file, "utf8")) as Array<{ id: string; jurisdiction: string; lang: Lang; caseType: "civil" | "commercial"; kind: "G" | "D" | "C"; facts: string; context: string }>
  return cases.map((c) => ({ id: c.id, jurisdiction: c.jurisdiction, lang: c.lang, kind: KIND[c.kind], caseType: c.caseType, truth: "computed", facts: c.facts, context: c.context }))
}
