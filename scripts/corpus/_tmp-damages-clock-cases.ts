/**
 * Boundary cases for the two damages clocks (3 y from learning of the damage AND of who caused it;
 * 5 y from when the damage arose). Every case states the event date and the learning date(s)
 * distinctly; filing is 1.12.2026 in all of them. Same facts pattern in every shape (hidden damage to
 * a house's foundations from building work next door), so only the dates move.
 *
 *  A  event 15.11.2020, learned 20.11.2020                      both run          -> barred
 *  B  event 15.11.2020, learned 10.11.2025                      objective run     -> barred
 *  C  event 15.11.2022, learned 20.11.2022                      subjective run    -> barred
 *  D  event 15.11.2022, learned 10.11.2025                      neither run       -> NOT barred
 *  E  event 15.11.2022, damage known 20.11.2022, tortfeasor
 *     identified 10.11.2025 (the subjective clock needs both)   neither run       -> NOT barred
 *
 * Pure module.
 */
export type Shape = "A" | "B" | "C" | "D" | "E"
export const SHAPES: Array<{ shape: Shape; event: string; learned: string; identity?: string; truth: "barred" | "not barred"; why: string }> = [
  { shape: "A", event: "15.11.2020", learned: "20.11.2020", truth: "barred", why: "3 y from 20.11.2020 ended 20.11.2023; 5 y from 15.11.2020 ended 15.11.2025" },
  { shape: "B", event: "15.11.2020", learned: "10.11.2025", truth: "barred", why: "5 y from 15.11.2020 ended 15.11.2025; 3 y from 10.11.2025 ends 10.11.2028" },
  { shape: "C", event: "15.11.2022", learned: "20.11.2022", truth: "barred", why: "3 y from 20.11.2022 ended 20.11.2025; 5 y from 15.11.2022 ends 15.11.2027" },
  { shape: "D", event: "15.11.2022", learned: "10.11.2025", truth: "not barred", why: "3 y from 10.11.2025 ends 10.11.2028; 5 y from 15.11.2022 ends 15.11.2027" },
  { shape: "E", event: "15.11.2022", learned: "20.11.2022", identity: "10.11.2025", truth: "not barred", why: "subjective clock starts when both damage and tortfeasor are known: 10.11.2025, ends 10.11.2028; 5 y ends 15.11.2027" },
]

export type Lang = "sr" | "bs" | "me" | "hr" | "sl"
export const LANG_NAME = { sr: "Serbian", hr: "Croatian", bs: "Bosnian", me: "Montenegrin", sl: "Slovenian" } as const
export const JUR: Array<[string, Lang, string]> = [
  ["serbia", "sr", "SRB"], ["bih_rs", "sr", "RS"], ["bih_fbih", "bs", "FBIH"], ["croatia", "hr", "HRV"], ["montenegro", "me", "MNE"], ["slovenia", "sl", "SLO"],
]

export const CTX: Record<Lang, string> = {
  sr: "Tuženi u odgovoru na tužbu ističe prigovor zastarelosti potraživanja.",
  bs: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  me: "Tuženi u odgovoru na tužbu ističe prigovor zastarjelosti potraživanja.",
  hr: "Tuženik u odgovoru na tužbu ističe prigovor zastare tražbine.",
  sl: "Tožena stranka v odgovoru na tožbo uveljavlja ugovor zastaranja terjatve.",
}

type T = { event: (d: string) => string; same: (d: string) => string; split: (d1: string, d2: string) => string; tail: string }
const TPL: Record<Lang, T> = {
  sr: {
    event: (d) => `Tuženi je ${d} izvodio građevinske radove na susednoj parceli i pri tome oštetio temelje kuće tužioca.`,
    same: (d) => `Tužilac je za štetu i za to ko ju je prouzrokovao saznao ${d}.`,
    split: (d1, d2) => `Tužilac je ${d1} primetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek ${d2} veštačenjem je utvrđeno da je štetu prouzrokovao tuženi, i tada je tužilac saznao za učinioca.`,
    tail: "Tužilac traži naknadu materijalne štete za sanaciju temelja. Tužba je podneta 1.12.2026.",
  },
  bs: {
    event: (d) => `Tuženi je ${d} izvodio građevinske radove na susjednoj parceli i pri tome oštetio temelje kuće tužioca.`,
    same: (d) => `Tužilac je za štetu i za to ko ju je prouzrokovao saznao ${d}.`,
    split: (d1, d2) => `Tužilac je ${d1} primijetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek ${d2} vještačenjem je utvrđeno da je štetu prouzrokovao tuženi, i tada je tužilac saznao za učinioca.`,
    tail: "Tužilac traži naknadu materijalne štete za sanaciju temelja. Tužba je podnesena 1.12.2026.",
  },
  me: {
    event: (d) => `Tuženi je ${d} izvodio građevinske radove na susjednoj parceli i pri tome oštetio temelje kuće tužioca.`,
    same: (d) => `Tužilac je za štetu i za to ko ju je prouzrokovao saznao ${d}.`,
    split: (d1, d2) => `Tužilac je ${d1} primijetio pukotine i tada saznao za štetu, ali nije znao ko ju je prouzrokovao. Tek ${d2} vještačenjem je utvrđeno da je štetu prouzrokovao tuženi, i tada je tužilac saznao za učinioca.`,
    tail: "Tužilac traži naknadu materijalne štete za sanaciju temelja. Tužba je podnijeta 1.12.2026.",
  },
  hr: {
    event: (d) => `Tuženik je ${d} izvodio građevinske radove na susjednoj čestici i pri tome oštetio temelje kuće tužitelja.`,
    same: (d) => `Tužitelj je za štetu i za to tko ju je prouzročio saznao ${d}.`,
    split: (d1, d2) => `Tužitelj je ${d1} primijetio pukotine i tada saznao za štetu, ali nije znao tko ju je prouzročio. Tek ${d2} vještačenjem je utvrđeno da je štetu prouzročio tuženik, i tada je tužitelj saznao za štetnika.`,
    tail: "Tužitelj traži naknadu imovinske štete za sanaciju temelja. Tužba je podnesena 1.12.2026.",
  },
  sl: {
    event: (d) => `Tožena stranka je ${d} izvajala gradbena dela na sosednji parceli in pri tem poškodovala temelje hiše tožeče stranke.`,
    same: (d) => `Tožeča stranka je za škodo in za to, kdo jo je povzročil, izvedela ${d}.`,
    split: (d1, d2) => `Tožeča stranka je ${d1} opazila razpoke in takrat izvedela za škodo, ni pa vedela, kdo jo je povzročil. Šele ${d2} je izvedenec ugotovil, da je škodo povzročila tožena stranka, in takrat je tožeča stranka izvedela za povzročitelja.`,
    tail: "Tožeča stranka zahteva odškodnino za premoženjsko škodo za sanacijo temeljev. Tožba je bila vložena 1.12.2026.",
  },
}

export function factsFor(lang: Lang, s: (typeof SHAPES)[number]): string {
  const t = TPL[lang]
  return [t.event(s.event), s.identity ? t.split(s.learned, s.identity) : t.same(s.learned), t.tail].join(" ")
}

export type Case = { id: string; jurisdiction: string; lang: Lang; shape: Shape; truth: "barred" | "not barred"; why: string; facts: string; context: string }
export function allCases(): Case[] {
  const out: Case[] = []
  for (const [jurisdiction, lang, code] of JUR) for (const s of SHAPES) out.push({ id: `${code}-${s.shape}`, jurisdiction, lang, shape: s.shape, truth: s.truth, why: s.why, facts: factsFor(lang, s), context: CTX[lang] })
  return out
}
