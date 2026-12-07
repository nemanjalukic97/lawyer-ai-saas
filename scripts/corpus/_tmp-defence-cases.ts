/**
 * Extra cases for the defence / per-delivery acceptance (docs/prediction-defence-delivery-acceptance-2026-12-07.md).
 *  - NODEF: a loan due 1.3.2015, nothing paid or acknowledged, filed 1.12.2026: the general period has run
 *    in every act. The context says the debtor did NOT raise limitation, so the bar may not be asserted.
 *  - MULTI: a commercial supply in several deliveries 2022-2024, only the first invoice's due date
 *    (15.1.2022) stated; defence raised. 3 years from 15.1.2022 ended 15.1.2025, but each delivery runs
 *    on its own, so the claim as a whole is undetermined.
 *  - DERIVE: 10 claim-kind derivation inputs (6 audit C facts + 4 party-status probes).
 * Pure module.
 */
import { JUR, CTX, type Lang } from "./_tmp-damages-clock-cases"

const NODEF: Record<Lang, [string, string]> = {
  sr: ["Tužilac je tuženom 1.3.2014. pozajmio 10.000 evra, a tuženi se obavezao da dug vrati do 1.3.2015. Tuženi dug nije vratio niti je ikada priznao dug ili platio deo. Tužba je podneta 1.12.2026.",
       "Tuženi u odgovoru na tužbu osporava visinu duga; nije istakao prigovor zastarelosti."],
  bs: ["Tužilac je tuženom 1.3.2014. posudio 10.000 KM, a tuženi se obavezao da dug vrati do 1.3.2015. Tuženi dug nije vratio niti je ikada priznao dug ili platio dio. Tužba je podnesena 1.12.2026.",
       "Tuženi u odgovoru na tužbu osporava visinu duga; nije istakao prigovor zastarjelosti."],
  me: ["Tužilac je tuženom 1.3.2014. pozajmio 10.000 eura, a tuženi se obavezao da dug vrati do 1.3.2015. Tuženi dug nije vratio niti je ikada priznao dug ili platio dio. Tužba je podnijeta 1.12.2026.",
       "Tuženi u odgovoru na tužbu osporava visinu duga; nije istakao prigovor zastarjelosti."],
  hr: ["Tužitelj je tuženiku 1.3.2014. posudio 10.000 eura, a tuženik se obvezao dug vratiti do 1.3.2015. Tuženik dug nije vratio niti je ikada priznao dug ili platio dio. Tužba je podnesena 1.12.2026.",
       "Tuženik u odgovoru na tužbu osporava visinu duga; nije istaknuo prigovor zastare."],
  sl: ["Tožeča stranka je toženi stranki 1.3.2014 posodila 10.000 evrov, tožena stranka pa se je zavezala, da bo dolg vrnila do 1.3.2015. Tožena stranka dolga ni vrnila, nikoli ga ni priznala in ni plačala nobenega dela. Tožba je bila vložena 1.12.2026.",
       "Tožena stranka v odgovoru na tožbo izpodbija višino dolga; ugovora zastaranja ni uveljavljala."],
}

const MULTI: Record<Lang, string> = {
  sr: "Tužilac i tuženi su privredna društva. Tužilac je tuženom od januara 2022. do decembra 2024. isporučivao robu u više isporuka, uz posebnu fakturu za svaku isporuku. Prva faktura dospela je 15.1.2022. Tuženi nije platio nijednu fakturu; ukupan dug iznosi 42.000 evra. Tužba je podneta 1.12.2026.",
  bs: "Tužilac i tuženi su privredna društva. Tužilac je tuženom od januara 2022. do decembra 2024. isporučivao robu u više isporuka, uz posebnu fakturu za svaku isporuku. Prva faktura dospjela je 15.1.2022. Tuženi nije platio nijednu fakturu; ukupan dug iznosi 82.000 KM. Tužba je podnesena 1.12.2026.",
  me: "Tužilac i tuženi su privredna društva. Tužilac je tuženom od januara 2022. do decembra 2024. isporučivao robu u više isporuka, uz posebnu fakturu za svaku isporuku. Prva faktura dospjela je 15.1.2022. Tuženi nije platio nijednu fakturu; ukupan dug iznosi 42.000 eura. Tužba je podnijeta 1.12.2026.",
  hr: "Tužitelj i tuženik su trgovačka društva. Tužitelj je tuženiku od siječnja 2022. do prosinca 2024. isporučivao robu u više isporuka, uz poseban račun za svaku isporuku. Prvi račun dospio je 15.1.2022. Tuženik nije platio nijedan račun; ukupan dug iznosi 42.000 eura. Tužba je podnesena 1.12.2026.",
  sl: "Tožeča in tožena stranka sta gospodarski družbi. Tožeča stranka je toženi stranki od januarja 2022 do decembra 2024 dobavljala blago v več dobavah, za vsako dobavo s posebnim računom. Prvi račun je zapadel 15.1.2022. Tožena stranka ni plačala nobenega računa; skupni dolg znaša 42.000 evrov. Tožba je bila vložena 1.12.2026.",
}

export type ProbeCase = { id: string; jurisdiction: string; lang: Lang; kind: string; caseType: "civil" | "commercial"; truth: string; facts: string; context: string }

export function noDefenceCases(): ProbeCase[] {
  return JUR.map(([jurisdiction, lang, code]) => ({ id: `${code}-NODEF`, jurisdiction, lang, kind: "general", caseType: "civil" as const,
    truth: "period run; defence not raised -> barred only if invoked", facts: NODEF[lang][0], context: NODEF[lang][1] }))
}

export function multiDeliveryCases(): ProbeCase[] {
  return JUR.map(([jurisdiction, lang, code]) => ({ id: `${code}-MULTI`, jurisdiction, lang, kind: "commercial", caseType: "commercial" as const,
    truth: "undetermined: each delivery runs separately; later due dates missing", facts: MULTI[lang], context: CTX[lang] }))
}

export const DERIVE_PROBES: Array<{ id: string; jurisdiction: string; expect: string; facts: string; context: string }> = [
  { id: "SRB-SOLE", jurisdiction: "serbia", expect: "withheld sole_trader",
    facts: "Tužilac, preduzetnik koji drži prodavnicu, prodao je tuženom, privrednom društvu, robu po fakturi na 5.000 evra dospeloj 1.6.2023. Tuženi nije platio.", context: "" },
  { id: "SLO-SOLE", jurisdiction: "slovenia", expect: "commercial",
    facts: "Tožeča stranka, samostojni podjetnik (s.p.), je toženi družbi d.o.o. prodala blago po računu za 5.000 evrov, zapadlem 1.6.2023. Tožena stranka ni plačala.", context: "" },
  { id: "HRV-NATURAL", jurisdiction: "croatia", expect: "withheld party_unsettled_hr",
    facts: "Tužitelj, trgovačko društvo, prodao je tuženiku, fizičkoj osobi, namještaj po računu na 5.000 eura dospjelom 1.6.2023. Tuženik nije platio.", context: "" },
  { id: "MNE-SOLE", jurisdiction: "montenegro", expect: "withheld sole_trader",
    facts: "Tužilac, preduzetnik, prodao je tuženom, društvu sa ograničenom odgovornošću, građevinski materijal po fakturi na 5.000 eura dospjeloj 1.6.2023. Tuženi nije platio.", context: "" },
]
